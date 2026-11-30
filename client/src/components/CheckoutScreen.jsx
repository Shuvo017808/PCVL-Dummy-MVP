import { useState } from 'react';
import PhoneOtpModal from './PhoneOtpModal.jsx';
import { apiRequest } from '../api/client.js';

export default function CheckoutScreen({ user, course, onRequireAuth, onPurchaseVerified, showToast }) {
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [paymentMethod, setPaymentMethod] = useState('card');
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!course) return null;
  const discount = course.original_price_bdt - course.price_bdt;

  async function openOtpFlow() {
    if (!user) {
      showToast('Please log in or sign up before completing your purchase.');
      onRequireAuth('checkout');
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest('/api/payments/sslcommerz/init', {
        method: 'POST',
        body: JSON.stringify({ courseId: course.id, paymentMethod })
      });

      if (res.gatewayUrl) {
        window.location.href = res.gatewayUrl;
        return;
      }
      // If SSLCommerz keys are not set, fallback smoothly to Phone OTP modal
      setShowOtpModal(true);
    } catch {
      setShowOtpModal(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="checkout" className="screen active">
      <div className="checkout">
        <div>
          <h1>Checkout</h1>
          <div className="checkout-card">
            <h2 style={{ marginTop: 0 }}>Billing details</h2>
            <div className="field">
              <label>Full name</label>
              <input
                placeholder="Enter your name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Email address</label>
              <input
                type="email"
                placeholder="name@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <h2>Payment method</h2>
          <label className="radio-row">
            <input
              type="radio"
              name="pay"
              checked={paymentMethod === 'card'}
              onChange={() => setPaymentMethod('card')}
            />
            <span>
              <strong>Credit or debit card</strong>
              <br />
              <small className="muted">Visa, Mastercard, SSLCommerz</small>
            </span>
          </label>
          <label className="radio-row">
            <input
              type="radio"
              name="pay"
              checked={paymentMethod === 'mobile_banking'}
              onChange={() => setPaymentMethod('mobile_banking')}
            />
            <span>
              <strong>Mobile Banking</strong>
              <br />
              <small className="muted">bKash / Nagad</small>
            </span>
          </label>
          <label className="radio-row">
            <input
              type="radio"
              name="pay"
              checked={paymentMethod === 'paypal'}
              onChange={() => setPaymentMethod('paypal')}
            />
            <span><strong>PayPal</strong></span>
          </label>

          {paymentMethod === 'card' && (
            <>
              <div className="field" style={{ marginTop: 15 }}>
                <label>Card number</label>
                <input placeholder="1234  5678  9012  3456" />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field">
                  <label>Expiry date</label>
                  <input placeholder="MM / YY" />
                </div>
                <div className="field">
                  <label>Security code</label>
                  <input placeholder="CVC" />
                </div>
              </div>
            </>
          )}

          <p className="muted" style={{ fontSize: 12 }}>
            By completing your purchase, you agree to our Terms of Use.
          </p>
        </div>

        <aside className="summary-card">
          <h2 style={{ marginTop: 0 }}>Order summary</h2>
          <div className="summary-course">
            <div className="mini-thumb">MERN</div>
            <div>
              <strong>{course.title}</strong>
              <p className="muted" style={{ margin: '5px 0', fontSize: 12 }}>{course.instructor_name}</p>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', margin: '10px 0' }}>
            <span>Original price</span>
            <span>৳ {course.original_price_bdt.toLocaleString()}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', margin: '10px 0' }}>
            <span>Discount</span>
            <span>− ৳ {discount.toLocaleString()}</span>
          </div>
          <div className="total">
            <span>Total</span>
            <span>৳ {course.price_bdt.toLocaleString()}</span>
          </div>
          <button
            className="btn primary wide"
            style={{ marginTop: 20 }}
            onClick={openOtpFlow}
            disabled={busy}
          >
            {busy ? 'Initiating payment...' : 'Complete purchase'}
          </button>
          <p className="muted" style={{ fontSize: 11, textAlign: 'center' }}>
            Secure payment · SSLCommerz Sandbox / Dummy Phone OTP
          </p>
        </aside>
      </div>

      {showOtpModal && (
        <PhoneOtpModal
          course={course}
          paymentMethod={paymentMethod}
          onClose={() => setShowOtpModal(false)}
          onVerified={(enrollment) => {
            setShowOtpModal(false);
            onPurchaseVerified(enrollment);
          }}
          showToast={showToast}
        />
      )}
    </section>
  );
}
