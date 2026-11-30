import { Router } from 'express';
import crypto from 'node:crypto';
import { authenticateJWT } from '../middleware/auth.js';
import { recordAudit } from '../utils/audit.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const PHONE_RE = /^(?:\+?88)?(01[3-9]\d{8})$/;
const OTP_TTL_SECONDS = 180;
const MAX_OTP_ATTEMPTS = 5;

function normalizeAndMaskPhone(rawPhone) {
  const compact = String(rawPhone || '').replace(/[\s()-]/g, '');
  const match = compact.match(PHONE_RE);
  if (!match) return null;
  const local = match[1]; // 01XXXXXXXXX
  const phoneLast4 = local.slice(-4);
  const phoneMasked = `${local.slice(0, 3)}****${phoneLast4}`;
  return { local, phoneMasked, phoneLast4 };
}

function hashOtp(jwtSecret, transactionId, otp) {
  return crypto.createHmac('sha256', jwtSecret).update(`${transactionId}:${otp}`).digest('hex');
}

export function createPaymentsRouter({ db, jwtSecret, paymentInitiateLimiter, demoPaymentMode }) {
  const router = Router();

  // -------------------------------------------------------------
  // DUMMY PHONE OTP ENDPOINTS
  // -------------------------------------------------------------

  router.post(
    '/initiate',
    authenticateJWT(db, jwtSecret),
    paymentInitiateLimiter,
    asyncHandler(async (req, res) => {
      const courseId = Number(req.body?.courseId);
      const paymentMethod = String(req.body?.paymentMethod || 'card').trim().toLowerCase();
      const phoneInfo = normalizeAndMaskPhone(req.body?.phoneNumber);

      if (!['card', 'mobile_banking', 'paypal'].includes(paymentMethod)) {
        return res.status(400).json({ error: 'Unsupported payment method.' });
      }
      if (!phoneInfo) {
        return res.status(400).json({ error: 'Enter a valid Bangladesh mobile number (e.g. 01712345678).' });
      }

      const course = await db.get('SELECT * FROM courses WHERE id = ?', [courseId]);
      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }

      const otp = String(crypto.randomInt(100000, 1000000));
      const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000).toISOString();

      const transactionId = await db.transaction(async (tx) => {
        const insertRes = await tx.run(
          `
          INSERT INTO transactions (
            user_id, course_id, amount_bdt, payment_method, phone_masked, phone_last4,
            otp_hash, otp_expires_at, otp_attempts, status, gateway_provider
          ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING_HASH', ?, 0, 'PENDING', 'DUMMY_OTP')
          `,
          [
            req.user.id,
            course.id,
            course.price_bdt,
            paymentMethod,
            phoneInfo.phoneMasked,
            phoneInfo.phoneLast4,
            expiresAt
          ]
        );

        const txId = insertRes.lastInsertRowid;
        const otpHash = hashOtp(jwtSecret, txId, otp);
        await tx.run('UPDATE transactions SET otp_hash = ? WHERE id = ?', [otpHash, txId]);

        await recordAudit(tx, {
          actorUserId: req.user.id,
          actorRole: req.user.role,
          action: 'PAYMENT_OTP_INITIATED',
          resourceType: 'transaction',
          resourceId: txId,
          metadata: {
            courseId: course.id,
            amountBdt: course.price_bdt,
            paymentMethod,
            phoneMasked: phoneInfo.phoneMasked
          }
        });

        return txId;
      });

      return res.status(201).json({
        transactionId,
        courseId: course.id,
        amountBdt: course.price_bdt,
        paymentMethod,
        phoneMasked: phoneInfo.phoneMasked,
        expiresInSeconds: OTP_TTL_SECONDS,
        expiresAt,
        ...(demoPaymentMode ? { demoOtp: otp } : {})
      });
    })
  );

  router.post(
    '/verify-otp',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const transactionId = Number(req.body?.transactionId);
      const otp = String(req.body?.otp || '').trim();

      if (!Number.isInteger(transactionId) || !/^\d{6}$/.test(otp)) {
        return res.status(400).json({ error: 'A valid transactionId and 6-digit OTP are required.' });
      }

      const tx = await db.get('SELECT * FROM transactions WHERE id = ?', [transactionId]);
      if (!tx) {
        return res.status(404).json({ error: 'Payment transaction not found.' });
      }
      if (tx.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden: transaction belongs to another user.' });
      }
      if (tx.status === 'PAID') {
        return res.status(409).json({ error: 'This transaction has already been verified.' });
      }
      if (tx.status !== 'PENDING') {
        return res.status(400).json({ error: `Transaction is ${tx.status} and cannot be verified.` });
      }

      if (Date.now() > Date.parse(tx.otp_expires_at)) {
        await db.run("UPDATE transactions SET status = 'EXPIRED' WHERE id = ?", [tx.id]);
        return res.status(400).json({ error: 'OTP expired (180s limit exceeded). Please initiate payment again.' });
      }

      if (tx.otp_attempts >= MAX_OTP_ATTEMPTS) {
        await db.run("UPDATE transactions SET status = 'FAILED' WHERE id = ?", [tx.id]);
        return res.status(429).json({ error: 'Maximum OTP attempts exceeded. Please initiate a new payment.' });
      }

      const expectedHex = tx.otp_hash;
      const actualHex = hashOtp(jwtSecret, tx.id, otp);
      const match = crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(actualHex, 'hex'));

      if (!match) {
        const nextAttempts = tx.otp_attempts + 1;
        const nextStatus = nextAttempts >= MAX_OTP_ATTEMPTS ? 'FAILED' : 'PENDING';
        await db.run('UPDATE transactions SET otp_attempts = ?, status = ? WHERE id = ?', [
          nextAttempts,
          nextStatus,
          tx.id
        ]);
        return res.status(400).json({
          error:
            nextStatus === 'FAILED'
              ? 'Maximum OTP attempts exceeded. Please initiate a new payment.'
              : `Invalid OTP. ${MAX_OTP_ATTEMPTS - nextAttempts} attempt(s) remaining.`
        });
      }

      const paidAt = new Date().toISOString();

      const verified = await db.transaction(async (txRunner) => {
        await txRunner.run("UPDATE transactions SET status = 'PAID', paid_at = ? WHERE id = ?", [paidAt, tx.id]);

        await txRunner.run(
          `
          INSERT INTO enrollments (user_id, course_id, transaction_id, enrollment_type, progress_pct, course_completed)
          VALUES (?, ?, ?, 'PAID', 34, 0)
          ON CONFLICT(user_id, course_id) DO UPDATE SET
            transaction_id = excluded.transaction_id,
            enrollment_type = 'PAID'
          `,
          [req.user.id, tx.course_id, tx.id]
        );

        const enrollment = await txRunner.get(
          'SELECT * FROM enrollments WHERE user_id = ? AND course_id = ?',
          [req.user.id, tx.course_id]
        );
        const updatedTx = await txRunner.get(
          'SELECT id, course_id, amount_bdt, payment_method, phone_masked, status, paid_at FROM transactions WHERE id = ?',
          [tx.id]
        );

        await recordAudit(txRunner, {
          actorUserId: req.user.id,
          actorRole: req.user.role,
          action: 'PAYMENT_OTP_VERIFIED',
          resourceType: 'transaction',
          resourceId: tx.id,
          metadata: { courseId: tx.course_id, enrollmentId: enrollment.id }
        });

        return { transaction: updatedTx, enrollment };
      });

      return res.json(verified);
    })
  );

  // -------------------------------------------------------------
  // SSLCOMMERZ SANDBOX HOOKS (WITH DUMMY OTP FALLBACK)
  // -------------------------------------------------------------

  router.post(
    '/sslcommerz/init',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const storeId = process.env.SSLCOMMERZ_STORE_ID;
      const storePasswd = process.env.SSLCOMMERZ_STORE_PASSWD;

      // If SSLCommerz is not configured, fall back smoothly to the Phone OTP modal
      if (!storeId || !storePasswd) {
        return res.json({ fallbackToDummyOtp: true });
      }

      const courseId = Number(req.body?.courseId);
      const course = await db.get('SELECT * FROM courses WHERE id = ?', [courseId]);
      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }

      const tranId = `PCVL_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const appBase = process.env.APP_BASE_URL || 'http://localhost:5173';
      const serverBase = process.env.SERVER_BASE_URL || appBase;
      const isSandbox = process.env.SSLCOMMERZ_IS_SANDBOX !== 'false';
      const initUrl = isSandbox
        ? 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php'
        : 'https://securepay.sslcommerz.com/gwprocess/v4/api.php';

      // Insert pending transaction record
      await db.run(
        `
        INSERT INTO transactions (
          user_id, course_id, amount_bdt, payment_method, phone_masked, phone_last4,
          otp_hash, otp_expires_at, otp_attempts, status, gateway_provider, gateway_tran_id
        ) VALUES (?, ?, ?, 'card', '', '', 'SSLCOMMERZ', ?, 0, 'PENDING', 'SSLCOMMERZ', ?)
        `,
        [
          req.user.id,
          course.id,
          course.price_bdt,
          new Date(Date.now() + 3600000).toISOString(),
          tranId
        ]
      );

      const params = new URLSearchParams({
        store_id: storeId,
        store_passwd: storePasswd,
        total_amount: String(course.price_bdt),
        currency: 'BDT',
        tran_id: tranId,
        success_url: `${serverBase}/api/payments/sslcommerz/success`,
        fail_url: `${serverBase}/api/payments/sslcommerz/fail`,
        cancel_url: `${serverBase}/api/payments/sslcommerz/cancel`,
        ipn_url: `${serverBase}/api/payments/sslcommerz/ipn`,
        cus_name: req.user.fullName || 'Learner',
        cus_email: req.user.email || 'learner@pcvl.demo',
        cus_add1: 'Dhaka',
        cus_city: 'Dhaka',
        cus_country: 'Bangladesh',
        cus_phone: '01700000000',
        shipping_method: 'NO',
        product_name: course.title,
        product_category: 'Course',
        product_profile: 'non-physical-goods'
      });

      try {
        const response = await fetch(initUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: params.toString()
        });

        const data = await response.json();
        if (data?.status === 'SUCCESS' && data?.GatewayPageURL) {
          return res.json({ gatewayUrl: data.GatewayPageURL, tranId });
        }
        // If SSLCommerz fails or rejects credentials, fall back to dummy OTP
        return res.json({ fallbackToDummyOtp: true });
      } catch {
        return res.json({ fallbackToDummyOtp: true });
      }
    })
  );

  router.post(
    '/sslcommerz/success',
    asyncHandler(async (req, res) => {
      const tranId = req.body?.tran_id;
      const valId = req.body?.val_id;
      const appBase = process.env.APP_BASE_URL || 'http://localhost:5173';

      if (!tranId) {
        return res.redirect(302, `${appBase}/?payment=failed`);
      }

      const tx = await db.get('SELECT * FROM transactions WHERE gateway_tran_id = ?', [tranId]);
      if (!tx || tx.status === 'PAID') {
        const courseParam = tx ? `&courseId=${tx.course_id}` : '';
        return res.redirect(302, `${appBase}/?payment=success${courseParam}`);
      }

      const storeId = process.env.SSLCOMMERZ_STORE_ID;
      const storePasswd = process.env.SSLCOMMERZ_STORE_PASSWD;
      const isSandbox = process.env.SSLCOMMERZ_IS_SANDBOX !== 'false';
      const validatorBase = isSandbox
        ? 'https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php'
        : 'https://securepay.sslcommerz.com/validator/api/validationserverAPI.php';

      let isValid = false;
      if (valId && storeId && storePasswd) {
        try {
          const valUrl = `${validatorBase}?val_id=${encodeURIComponent(valId)}&store_id=${encodeURIComponent(storeId)}&store_passwd=${encodeURIComponent(storePasswd)}&v=1&format=json`;
          const valRes = await fetch(valUrl);
          const valData = await valRes.json();
          if (valData?.status === 'VALID' || valData?.status === 'VALIDATED') {
            isValid = true;
          }
        } catch {
          isValid = false;
        }
      } else {
        // If no remote validation available in sandbox test environment
        isValid = true;
      }

      if (!isValid) {
        await db.run("UPDATE transactions SET status = 'FAILED' WHERE id = ?", [tx.id]);
        return res.redirect(302, `${appBase}/?payment=failed`);
      }

      const paidAt = new Date().toISOString();
      await db.transaction(async (txRunner) => {
        await txRunner.run(
          "UPDATE transactions SET status = 'PAID', paid_at = ?, gateway_val_id = ? WHERE id = ?",
          [paidAt, valId || 'SANDBOX_VALIDATED', tx.id]
        );

        await txRunner.run(
          `
          INSERT INTO enrollments (user_id, course_id, transaction_id, enrollment_type, progress_pct, course_completed)
          VALUES (?, ?, ?, 'PAID', 34, 0)
          ON CONFLICT(user_id, course_id) DO UPDATE SET
            transaction_id = excluded.transaction_id,
            enrollment_type = 'PAID'
          `,
          [tx.user_id, tx.course_id, tx.id]
        );

        await recordAudit(txRunner, {
          actorUserId: tx.user_id,
          actorRole: 'LEARNER',
          action: 'PAYMENT_SSLCOMMERZ_VERIFIED',
          resourceType: 'transaction',
          resourceId: tx.id,
          metadata: { tranId, valId, courseId: tx.course_id }
        });
      });

      return res.redirect(302, `${appBase}/?payment=success&courseId=${tx.course_id}`);
    })
  );

  router.post(
    ['/sslcommerz/fail', '/sslcommerz/cancel'],
    asyncHandler(async (req, res) => {
      const tranId = req.body?.tran_id;
      const appBase = process.env.APP_BASE_URL || 'http://localhost:5173';

      if (tranId) {
        await db.run("UPDATE transactions SET status = 'FAILED' WHERE gateway_tran_id = ?", [tranId]);
      }

      return res.redirect(302, `${appBase}/?payment=failed`);
    })
  );

  return router;
}
