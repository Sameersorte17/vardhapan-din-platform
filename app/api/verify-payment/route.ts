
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

    // Validate incoming payment details.
    if (
      !Number.isInteger(orderId) ||
      orderId <= 0 ||
      typeof razorpay_order_id !== "string" ||
      !razorpay_order_id ||
      typeof razorpay_payment_id !== "string" ||
      !razorpay_payment_id ||
      typeof razorpay_signature !== "string" ||
      !/^[0-9a-f]{64}$/i.test(razorpay_signature)
    ) {
      console.error("Invalid Razorpay payment details received.");

      return NextResponse.json(
        { success: false, message: "Invalid payment details." },
        { status: 400 }
      );
    }

    // Fetch order from database.
    const [rows]: any = await pool.execute(
      `SELECT id, payment_status, razorpay_order_id
       FROM orders
       WHERE id = ?
       LIMIT 1`,
      [orderId]
    );

    if (rows.length === 0) {
      return NextResponse.json(
        { success: false, message: "Order not found." },
        { status: 404 }
      );
    }

    const order = rows[0];

    // Validate order status and Razorpay order ID.
    if (
      order.payment_status === "paid" ||
      !order.razorpay_order_id ||
      order.razorpay_order_id !== razorpay_order_id
    ) {
      console.error("Razorpay order validation failed.", {
        orderId,
        paymentStatus: order.payment_status,
        orderIdMatches:
          order.razorpay_order_id === razorpay_order_id,
      });

      return NextResponse.json(
        {
          success: false,
          message: "Order is invalid or already paid.",
        },
        { status: 400 }
      );
    }

    // Get Razorpay secret from server environment.
    const secret = process.env.RAZORPAY_KEY_SECRET;

    if (!secret) {
      throw new Error("Razorpay secret is missing.");
    }

    // Generate expected Razorpay signature.
    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const received = Buffer.from(razorpay_signature, "hex");
    const expected = Buffer.from(expectedSignature, "hex");

    // Verify payment signature safely.
    const signatureMatches =
      received.length === expected.length &&
      crypto.timingSafeEqual(received, expected);

    if (!signatureMatches) {
      console.error("RAZORPAY SIGNATURE MISMATCH", {
        orderId,
        orderMatches:
          order.razorpay_order_id === razorpay_order_id,
        paymentIdPresent: Boolean(razorpay_payment_id),
        signaturePresent: Boolean(razorpay_signature),
        receivedSignatureLength: razorpay_signature.length,
        expectedSignatureLength: expectedSignature.length,
        receivedIsValidHex:
          /^[0-9a-f]{64}$/i.test(razorpay_signature),
      });

      return NextResponse.json(
        {
          success: false,
          message: "Payment signature verification failed.",
        },
        { status: 400 }
      );
    }

    // Generate a secure random download token.
    const downloadToken = crypto.randomBytes(32).toString("hex");

    // Store only the SHA-256 hash of the download token.
    const tokenHash = crypto
      .createHash("sha256")
      .update(downloadToken)
      .digest("hex");

    // Mark payment as successful and generate download access.
    await pool.execute(
      `UPDATE orders
       SET payment_status = 'paid',
           razorpay_payment_id = ?,
           download_token_hash = ?,
           download_token_expires_at = DATE_ADD(NOW(), INTERVAL 7 DAY)
       WHERE id = ?`,
      [razorpay_payment_id, tokenHash, orderId]
    );

    console.log("Razorpay payment verified successfully.", {
      orderId,
      paymentIdPresent: true,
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
