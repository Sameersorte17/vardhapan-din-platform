
"use client";

import { useState, type FormEvent } from "react";

declare global {
  interface Window {
    Razorpay: any;
  }
}

const PDF_PRICE = 149;

const languages = [
  { id: "English", name: "English PDF" },
  { id: "Marathi", name: "Marathi PDF" },
  { id: "Hindi", name: "Hindi PDF" },
];

const loadRazorpayScript = (): Promise<boolean> => {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);

    document.body.appendChild(script);
  });
};

export default function Home() {
  const [form, setForm] = useState({
    name: "",
    mobile: "",
    email: "",
  });

  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  const [purchasedLanguages, setPurchasedLanguages] = useState<string[]>([]);

  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [pendingOrderId, setPendingOrderId] = useState<number | null>(null);

  const [downloadToken, setDownloadToken] = useState<string | null>(null);
  const [downloadingLanguage, setDownloadingLanguage] = useState("");
  const [downloadError, setDownloadError] = useState("");

  const totalAmount = selectedLanguages.length * PDF_PRICE;

  const toggleLanguage = (language: string) => {
    if (downloadToken) return;

    setSelectedLanguages((current) =>
      current.includes(language)
        ? current.filter((item) => item !== language)
        : [...current, language]
    );

    setError("");
    setSuccessMessage("");
    setPendingOrderId(null);
  };

  // Mobile-compatible PDF download function
  const handleDownload = async (language: string) => {
    if (!downloadToken || !purchasedLanguages.includes(language)) {
      setDownloadError("You are not authorized to download this PDF.");
      return;
    }

    setDownloadingLanguage(language);
    setDownloadError("");

    // Detect iPhone and iPad browsers
    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" &&
        navigator.maxTouchPoints > 1);

    // Open tab immediately to reduce popup blocking on iOS
    const downloadTab = isIOS
      ? window.open("about:blank", "_blank")
      : null;

    try {
      const response = await fetch("/api/download", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          downloadToken,
          language,
        }),
      });

      if (!response.ok) {
        let message = "Unable to download PDF.";

        try {
          const result = await response.json();
          message = result.message || message;
        } catch {
          // Keep default error message
        }

        throw new Error(message);
      }

      const blob = await response.blob();

      if (blob.size === 0) {
        throw new Error("The PDF file is empty. Please try again.");
      }

      const pdfBlob = new Blob([blob], {
        type: "application/pdf",
      });

      const url = URL.createObjectURL(pdfBlob);
      const filename = `${language.toLowerCase()}.pdf`;

      if (isIOS) {
        // iPhone/iPad Safari opens the PDF for preview.
        // Customer can use Share > Save to Files.
        if (downloadTab && !downloadTab.closed) {
          downloadTab.location.href = url;
        } else {
          window.location.href = url;
        }
      } else {
        // Android Chrome and desktop browsers
        const link = document.createElement("a");

        link.href = url;
        link.download = filename;
        link.style.display = "none";

        document.body.appendChild(link);
        link.click();
        link.remove();
      }

      // Allow time for the browser to process the PDF
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 120000);

    } catch (err) {
      if (downloadTab && !downloadTab.closed) {
        downloadTab.close();
      }

      setDownloadError(
        err instanceof Error
          ? err.message
          : "Download failed. Please try again."
      );
    } finally {
      setDownloadingLanguage("");
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (downloadToken) return;

    setError("");
    setSuccessMessage("");

    if (!form.name.trim()) {
      setError("Please enter your full name.");
      return;
    }

    if (!/^[0-9]{10}$/.test(form.mobile)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      setError("Please enter a valid email address.");
      return;
    }

    if (selectedLanguages.length === 0) {
      setError("Please select at least one PDF edition.");
      return;
    }

    setIsSubmitting(true);

    try {
      const scriptLoaded = await loadRazorpayScript();

      if (!scriptLoaded) {
        throw new Error("Unable to load Razorpay. Please try again.");
      }

      let orderId = pendingOrderId;

      if (!orderId) {
        const registerResponse = await fetch("/api/register", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: form.name.trim(),
            mobile: form.mobile,
            email: form.email.trim(),
            selectedLanguages,
          }),
        });

        const registration = await registerResponse.json();

        if (!registerResponse.ok || !registration.success) {
          throw new Error(
            registration.message || "Unable to save customer details."
          );
        }

        orderId = registration.orderId;
        setPendingOrderId(orderId);
      }

      const paymentResponse = await fetch("/api/create-payment", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ orderId }),
      });

      const paymentOrder = await paymentResponse.json();

      if (!paymentResponse.ok || !paymentOrder.success) {
        throw new Error(
          paymentOrder.message || "Unable to start payment."
        );
      }

      const orderLanguages = [...selectedLanguages];

      const options = {
        key: paymentOrder.keyId,
        amount: paymentOrder.amount,
        currency: paymentOrder.currency,
        name: "Sakal Media Group",
        description: "Vardhapan Din Digital Edition",
        order_id: paymentOrder.razorpayOrderId,

        prefill: {
          name: form.name.trim(),
          email: form.email.trim(),
          contact: form.mobile,
        },

        theme: {
          color: "#1c3768",
        },

        handler: async (response: any) => {
          try {
            const verifyResponse = await fetch("/api/verify-payment", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                orderId,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });

            const verification = await verifyResponse.json();

            if (!verifyResponse.ok || !verification.success) {
              throw new Error(
                verification.message || "Payment verification failed."
              );
            }

            if (!verification.downloadToken) {
              throw new Error(
                "Payment verified, but download access was not generated. Please contact support."
              );
            }

            setDownloadToken(verification.downloadToken);
            setPurchasedLanguages(orderLanguages);

            setSuccessMessage(
              `Payment successful! Your Order ID is ${orderId}. Amount paid: ₹${paymentOrder.amount / 100}.`
            );

            setPendingOrderId(null);

          } catch (verificationError) {
            setError(
              verificationError instanceof Error
                ? verificationError.message
                : "Payment verification failed. Please contact support."
            );
          } finally {
            setIsSubmitting(false);
          }
        },

        modal: {
          ondismiss: () => {
            setIsSubmitting(false);
            setError("Payment was not completed. You can try again.");
          },
        },
      };

      const razorpay = new window.Razorpay(options);

      razorpay.on("payment.failed", (response: any) => {
        setError(
          response.error?.description ||
            "Payment failed. Please try again."
        );

        setIsSubmitting(false);
      });

      razorpay.open();

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );

      setIsSubmitting(false);
    }
  };

  return (
    <main className="page">
      <div className="background">
        <img
          src="/vardhapan-cover.jpg"
          alt="Vardhapan Din"
          className="backgroundImage"
        />
      </div>

      <div className="overlay"></div>

      <section className="formCard">
        <div className="logoSection">
          <img
            src="/sakal-logo.jpg"
            alt="Sakal Media Group"
            className="logo"
          />
        </div>

        <div className="edition">DIGITAL EDITION 2026</div>

        <h1>Vardhapan Din</h1>

        <p className="subtitle">
          Welcome! Register your details and select your preferred digital editions.
        </p>

        <form onSubmit={handleSubmit}>
          <div className="inputGroup">
            <label>Full Name *</label>

            <input
              type="text"
              placeholder="Enter your full name"
              value={form.name}
              disabled={!!downloadToken}
              onChange={(e) => {
                setForm({ ...form, name: e.target.value });
                setError("");
                setSuccessMessage("");
                setPendingOrderId(null);
              }}
              required
            />
          </div>

          <div className="inputGroup">
            <label>Mobile Number *</label>

            <input
              type="tel"
              inputMode="numeric"
              placeholder="Enter 10-digit mobile number"
              maxLength={10}
              value={form.mobile}
              disabled={!!downloadToken}
              onChange={(e) => {
                setForm({
                  ...form,
                  mobile: e.target.value.replace(/\D/g, ""),
                });

                setError("");
                setSuccessMessage("");
                setPendingOrderId(null);
              }}
              required
            />
          </div>

          <div className="inputGroup">
            <label>Email Address *</label>

            <input
              type="email"
              placeholder="Enter your email address"
              value={form.email}
              disabled={!!downloadToken}
              onChange={(e) => {
                setForm({ ...form, email: e.target.value });
                setError("");
                setSuccessMessage("");
                setPendingOrderId(null);
              }}
              required
            />
          </div>

          <div className="languageSection">
            <h2>Select Your Digital Editions *</h2>

            <p className="languageSubtitle">
              Choose one or more languages. Each PDF costs ₹{PDF_PRICE}.
            </p>

            {languages.map((language) => (
              <label
                key={language.id}
                className={`languageOption ${
                  selectedLanguages.includes(language.id) ? "selected" : ""
                }`}
              >
                <div className="languageLeft">
                  <input
                    type="checkbox"
                    checked={selectedLanguages.includes(language.id)}
                    disabled={!!downloadToken}
                    onChange={() => toggleLanguage(language.id)}
                  />

                  <span>{language.name}</span>
                </div>

                <strong>₹{PDF_PRICE}</strong>
              </label>
            ))}
          </div>

          <div className="priceSummary">
            <div className="summaryRow">
              <span>Selected Editions</span>
              <strong>{selectedLanguages.length}</strong>
            </div>

            <div className="summaryRow">
              <span>Price per PDF</span>
              <strong>₹{PDF_PRICE}</strong>
            </div>

            <div className="totalRow">
              <span>Total Amount</span>
              <strong>₹{totalAmount}</strong>
            </div>
          </div>

          {error && <p className="error">{error}</p>}

          {successMessage && (
            <p className="successMessage">{successMessage}</p>
          )}

          {!downloadToken && (
            <button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Please wait..." : "Continue to Payment →"}
            </button>
          )}
        </form>

        {downloadToken && (
          <div className="downloadSection">
            <div className="downloadIcon">✓</div>

            <h2>Your Payment is Successful!</h2>

            <p className="downloadDescription">
              Your purchased digital editions are ready. Click below to download.
            </p>

            {purchasedLanguages.map((language) => (
              <button
                key={language}
                type="button"
                className="downloadButton"
                disabled={downloadingLanguage !== ""}
                onClick={() => handleDownload(language)}
              >
                {downloadingLanguage === language
                  ? "Preparing PDF..."
                  : `Download ${language} PDF ↓`}
              </button>
            ))}

            {downloadError && (
              <p className="error">{downloadError}</p>
            )}

            <p className="expiryNote">
              Your download access is valid for 7 days.
            </p>
          </div>
        )}

        <footer>
          <p>Powered by Sakal Media Group</p>
          <p>© 2026 All Rights Reserved</p>
        </footer>
      </section>

      <style jsx>{`
        * {
          box-sizing: border-box;
        }

        .page {
          min-height: 100vh;
          min-height: 100svh;
          width: 100%;
          position: relative;
          display: flex;
          justify-content: center;
          align-items: center;
          padding: 35px 20px;
          overflow-x: hidden;
          background: #26364d;
        }

        .background {
          position: fixed;
          inset: 0;
          z-index: 0;
          display: flex;
          justify-content: center;
          align-items: center;
          background: #26364d;
        }

        .backgroundImage {
          width: 100%;
          height: 100%;
          object-fit: contain;
          object-position: center;
          filter: blur(2px);
        }

        .overlay {
          position: fixed;
          inset: 0;
          background: rgba(8, 20, 43, 0.48);
          z-index: 1;
        }

        .formCard {
          position: relative;
          z-index: 2;
          width: 100%;
          max-width: 440px;
          padding: 35px 32px 28px;
          background: #fff;
          border-radius: 16px;
          box-shadow: 0 15px 50px rgba(0,0,0,0.22);
        }

        .logoSection {
          width: 100%;
          display: flex;
          justify-content: center;
          align-items: center;
          margin-bottom: 25px;
        }

        .logo {
          width: 210px;
          height: 110px;
          object-fit: contain;
          display: block;
        }

        .edition {
          display: table;
          margin: 0 auto 12px;
          padding: 6px 13px;
          border-radius: 20px;
          background: #fff1d9;
          color: #b45a16;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.5px;
        }

        h1 {
          text-align: center;
          font-size: 26px;
          color: #1c3768;
          margin: 0 0 8px;
          font-weight: 800;
        }

        .subtitle {
          text-align: center;
          color: #6b7280;
          font-size: 12px;
          line-height: 1.6;
          margin: 0 0 25px;
        }

        .inputGroup {
          margin-bottom: 17px;
        }

        .inputGroup label {
          display: block;
          font-size: 12px;
          font-weight: 600;
          color: #303b4d;
          margin-bottom: 8px;
        }

        input:not([type="checkbox"]) {
          width: 100%;
          height: 45px;
          padding: 0 13px;
          border: 1px solid #e0e4ea;
          border-radius: 8px;
          background: #fafbfc;
          outline: none;
          font-size: 13px;
          color: #222;
        }

        input:focus {
          border-color: #1c3768;
          background: #fff;
          box-shadow: 0 0 0 3px rgba(28,55,104,0.08);
        }

        input:disabled {
          opacity: 0.75;
          cursor: not-allowed;
        }

        .languageSection {
          margin-top: 24px;
        }

        .languageSection h2 {
          font-size: 14px;
          color: #1c3768;
          font-weight: 700;
          margin: 0 0 6px;
        }

        .languageSubtitle {
          font-size: 11px;
          color: #777;
          margin: 0 0 13px;
        }

        .languageOption {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 13px;
          border: 1px solid #e0e4ea;
          border-radius: 8px;
          margin-bottom: 9px;
          cursor: pointer;
          transition: 0.2s;
          color: #303b4d;
          font-size: 13px;
        }

        .languageOption.selected {
          border-color: #1c3768;
          background: #f1f5fc;
        }

        .languageLeft {
          display: flex;
          align-items: center;
          gap: 11px;
        }

        .languageLeft input {
          width: 17px;
          height: 17px;
          accent-color: #1c3768;
          cursor: pointer;
        }

        .languageOption strong {
          color: #1c3768;
        }

        .languageOption input:disabled {
          cursor: not-allowed;
        }

        .priceSummary {
          margin-top: 19px;
          padding: 15px;
          background: #f5f7fa;
          border-radius: 9px;
        }

        .summaryRow,
        .totalRow {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 12px;
          color: #626b79;
          margin-bottom: 11px;
        }

        .summaryRow strong {
          color: #303b4d;
        }

        .totalRow {
          border-top: 1px solid #dce1e8;
          padding-top: 12px;
          margin: 0;
          font-size: 14px;
          font-weight: 700;
          color: #1c3768;
        }

        .totalRow strong {
          font-size: 21px;
          color: #b3262d;
        }

        button {
          width: 100%;
          height: 47px;
          border: none;
          border-radius: 8px;
          background: #1c3768;
          color: white;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          margin-top: 18px;
        }

        button:hover {
          background: #142b54;
        }

        button:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }

        .error {
          font-size: 12px;
          color: #dc2626;
          margin-top: 12px;
        }

        .successMessage {
          font-size: 12px;
          color: #15803d;
          background: #f0fdf4;
          padding: 12px;
          border-radius: 8px;
          margin-top: 12px;
          line-height: 1.6;
        }

        .downloadSection {
          margin-top: 20px;
          padding: 18px;
          background: #f0fdf4;
          border: 1px solid #bbf7d0;
          border-radius: 10px;
          text-align: center;
        }

        .downloadIcon {
          width: 42px;
          height: 42px;
          margin: 0 auto 12px;
          display: flex;
          justify-content: center;
          align-items: center;
          border-radius: 50%;
          background: #166534;
          color: white;
          font-size: 23px;
          font-weight: bold;
        }

        .downloadSection h2 {
          color: #166534;
          font-size: 16px;
          margin: 0 0 8px;
        }

        .downloadDescription {
          font-size: 12px;
          color: #4b5563;
          line-height: 1.6;
          margin: 0 0 12px;
        }

        .downloadButton {
          width: 100%;
          margin-top: 10px;
          background: #166534;
        }

        .downloadButton:hover {
          background: #14532d;
        }

        .downloadButton:disabled {
          opacity: 0.65;
        }

        .expiryNote {
          margin-top: 14px;
          font-size: 10px;
          color: #64748b;
        }

        footer {
          border-top: 1px solid #eee;
          margin-top: 23px;
          padding-top: 16px;
          text-align: center;
          color: #9299a3;
          font-size: 10px;
          line-height: 1.6;
        }

        footer p {
          margin: 2px 0;
        }

        @media (max-width: 480px) {
          .page {
            padding: 22px 14px;
            align-items: center;
          }

          .formCard {
            max-width: 100%;
            padding: 27px 22px 23px;
            border-radius: 13px;
          }

          .logo {
            width: 190px;
            height: 100px;
          }

          .logoSection {
            margin-bottom: 20px;
          }

          h1 {
            font-size: 23px;
          }

          .subtitle {
            font-size: 11px;
          }
        }

        @media (max-width: 360px) {
          .formCard {
            padding: 23px 17px;
          }

          .logo {
            width: 170px;
            height: 90px;
          }
        }
      `}</style>
    </main>
  );
}
