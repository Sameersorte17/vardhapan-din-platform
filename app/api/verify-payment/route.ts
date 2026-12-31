
import { NextResponse } from "next/server";
import crypto from "crypto";
import pool from "@/lib/db";



export async function POST(request: Request) {
  try {
    const {
      orderId,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = await request.json();

    if (
      !Number.isInteger(orderId) ||
      orderId <= 0 ||
      typeof razorpay_order_id !== "string" ||
      !razorpay_order_id ||
      typeof razorpay_payment_id !== "string" ||
      !/^pay_[A-Za-z0-9]+$/.test(razorpay_payment_id) ||
      typeof razorpay_signature !== "string" ||
      !/^[0-9a-f]{64}$/i.test(razorpay_signature)
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid payment details." },
        { status: 400 }
      );
    }

    const [rows]: any = await pool.execute(
      `SELECT id, payment_status, razorpay_order_id, total_amount
       FROM orders
       WHERE id = ?
       LIMIT 1`,
      [orderId]
    );

    if (!rows.length) {
      return NextResponse.json(
        { success: false, message: "Order not found." },
        { status: 404 }
      );
    }

    const order = rows[0];

    if (order.razorpay_order_id !== razorpay_order_id) {
      console.error("RAZORPAY ORDER ID MISMATCH", { orderId });

      return NextResponse.json(
        { success: false, message: "Order ID mismatch." },
        { status: 400 }
      );
    }

    if (order.payment_status === "paid") {
      return NextResponse.json(
        { success: false, message: "Order already paid." },
        { status: 409 }
      );
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
      throw new Error("Razorpay credentials missing.");
    }

    // Method 1: Standard Razorpay signature verification.
    const expectedSignature = crypto
      .createHmac("sha256", keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const signatureMatches = crypto.timingSafeEqual(
      Buffer.from(expectedSignature, "hex"),
      Buffer.from(razorpay_signature, "hex")
    );

    let paymentVerified = signatureMatches;
    let verificationMethod = "signature";

    // Method 2: Verify directly with Razorpay if signature mismatches.
    if (!signatureMatches) {
      console.warn("Signature mismatch. Checking Razorpay API.", {
        orderId,
      });

      const credentials = Buffer.from(
        `${keyId}:${keySecret}`
      ).toString("base64");

      const razorpayResponse = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(
          razorpay_payment_id
        )}`,
        {
          method: "GET",
          headers: {
            Authorization: `Basic ${credentials}`,
          },
          cache: "no-store",
        }
      );

      if (!razorpayResponse.ok) {
        console.error(
          "Razorpay API error:",
          razorpayResponse.status
        );

        return NextResponse.json(
          {
            success: false,
            message: "Unable to confirm payment with Razorpay.",
          },
          { status: 502 }
        );
      }

      const payment = await razorpayResponse.json();

      paymentVerified =
        payment.id === razorpay_payment_id &&
        payment.order_id === razorpay_order_id &&
        payment.status === "captured" &&
        Number(payment.amount) === Number(order.total_amount) * 100 &&
        payment.currency === "INR";

      verificationMethod = "razorpay_api";

      if (!paymentVerified) {
        console.error("RAZORPAY PAYMENT VALIDATION FAILED", {
          orderId,
          paymentStatus: payment.status,
          orderMatches: payment.order_id === razorpay_order_id,
          amountMatches:
            Number(payment.amount) === Number(order.total_amount) * 100,
          currency: payment.currency,
        });

        return NextResponse.json(
          {
            success: false,
            message: "Payment could not be confirmed.",
          },
          { status: 400 }
        );
      }
    }

    if (!paymentVerified) {
      return NextResponse.json(
        { success: false, message: "Payment verification failed." },
        { status: 400 }
      );
    }

    // Generate secure download token.
    const downloadToken = crypto.randomBytes(32).toString("hex");

    const tokenHash = crypto
      .createHash("sha256")
      .update(downloadToken)
      .digest("hex");

    // Update only the matching pending order.
    const [result]: any = await pool.execute(
      `UPDATE orders
       SET payment_status = 'paid',
           razorpay_payment_id = ?,
           download_token_hash = ?,
           download_token_expires_at =
             DATE_ADD(NOW(), INTERVAL 7 DAY)
       WHERE id = ?
         AND payment_status = 'pending'
         AND razorpay_order_id = ?`,
      [
        razorpay_payment_id,
        tokenHash,
        orderId,
        razorpay_order_id,
      ]
    );

    if (result.affectedRows !== 1) {
      return NextResponse.json(
        {
          success: false,
          message: "Order update failed. Please check payment status.",
        },
        { status: 409 }
      );
    }

    console.log("PAYMENT VERIFIED SUCCESSFULLY", {
      orderId,
      verificationMethod,
    });

    return NextResponse.json({
      success: true,
      message: "Payment verified successfully.",
      orderId,
      downloadToken,
    });

  } catch (error) {
    console.error("Payment verification error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to verify payment.",
      },
      { status: 500 }
    );
  }
}
