import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function PhoneOtpModal({ course, paymentMethod, onClose, onVerified, showToast }) {
  const [phoneNumber, setPhoneNumber] = useState('01712345678');
  const [step, setStep] = useState('phone'); // 'phone' | 'otp'
  const [transactionId, setTransactionId] = useState(null);
  const [demoOtp, setDemoOtp] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(180);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (step !== 'otp') return undefined;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [step]);

  async function initiateOtp(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const data = await apiRequest('/api/payments/initiate', {
        method: 'POST',
        body: JSON.stringify({
          courseId: course.id,
          paymentMethod,
          phoneNumber
        })
      });
      setTransactionId(data.transactionId);
      setDemoOtp(data.demoOtp || '');
      setSecondsLeft(data.expiresInSeconds || 180);
      setStep('otp');
      if (data.demoOtp) {
        showToast(`📱 Demo SMS to ${phoneNumber}: Your payment OTP is ${data.demoOtp}`);
      } else {
        showToast(`OTP sent to ${data.phoneMasked}.`);
      }
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const data = await apiRequest('/api/payments/verify-otp', {
        method: 'POST',
        body: JSON.stringify({
          transactionId,
          otp: otpInput
        })
      });
      showToast('Payment verified (PAID). Course unlocked.');
      onVerified(data.enrollment);
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Phone OTP Verification">
      <div className="modal-card">
        <div className="modal-head">
          <h3>Phone OTP Verification</h3>
          <button type="button" className="btn small ghost" onClick={onClose}>✕</button>
        </div>

        {step === 'phone' ? (
          <form onSubmit={initiateOtp}>
            <p className="muted" style={{ marginTop: 0 }}>
              Confirm your <strong>৳ {course.price_bdt.toLocaleString()}</strong> demo purchase using a simulated
              6-digit mobile OTP.
            </p>
            <div className="field">
              <label htmlFor="otp-phone">Mobile number (Bangladesh)</label>
              <input
                id="otp-phone"
                type="tel"
                placeholder="01712345678"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                required
              />
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn primary" disabled={busy}>
                {busy ? 'Sending OTP...' : 'Send 6-digit OTP'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={verifyOtp}>
            {demoOtp && (
              <div className="sms-toast">
                📱 Demo SMS to {phoneNumber}: Your payment OTP is <strong>{demoOtp}</strong>
              </div>
            )}
            <p className="muted">
              Enter the 6-digit code to verify transaction #{transactionId}. Expires in{' '}
              <strong>
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
              </strong>.
            </p>
            <div className="field">
              <label htmlFor="otp-code">6-digit OTP</label>
              <input
                id="otp-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="123456"
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                required
              />
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between', alignItems: 'center' }}>
              <button type="button" className="link" onClick={() => setStep('phone')}>
                ← Change number
              </button>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn" onClick={onClose}>Cancel</button>
                <button type="submit" className="btn primary" disabled={busy || secondsLeft === 0}>
                  {busy ? 'Verifying...' : 'Verify & Unlock'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
