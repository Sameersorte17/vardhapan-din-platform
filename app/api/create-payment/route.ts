import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import pool from "@/lib/db";

// export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const { orderId } = await request.json();

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return NextResponse.json(
        { success: false, message: "Invalid order ID." },
        { status: 400 }
      );
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
      throw new Error("Razorpay API keys are missing.");
    }

    const [rows]: any = await pool.execute(
      `SELECT id, total_amount, payment_status, razorpay_order_id
       FROM orders WHERE id = ? LIMIT 1`,
      [orderId]
    );

    if (rows.length === 0) {
      return NextResponse.json(
        { success: false, message: "Order not found." },
        { status: 404 }
      );
    }

    const order = rows[0];

    if (order.payment_status === "paid") {
      return NextResponse.json(
        { success: false, message: "This order is already paid." },
        { status: 400 }
      );
    }

    // Reuse an existing Razorpay order if one was already created.
    if (order.razorpay_order_id) {
      return NextResponse.json({
        success: true,
        keyId,
        razorpayOrderId: order.razorpay_order_id,
        amount: order.total_amount * 100,
        currency: "INR",
      });
    }

    const razorpay = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });

    const razorpayOrder = await razorpay.orders.create({
      amount: order.total_amount * 100,
      currency: "INR",
      receipt: `vd_order_${order.id}`,
    });

    await pool.execute(
      `UPDATE orders SET razorpay_order_id = ? WHERE id = ?`,
      [razorpayOrder.id, order.id]
    );

    return NextResponse.json({
      success: true,
      keyId,
      razorpayOrderId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
    });
  } catch (error) {
    console.error("Create payment error:", error);

    return NextResponse.json(
      { success: false, message: "Unable to create payment order." },
      { status: 500 }
    );
  }
}