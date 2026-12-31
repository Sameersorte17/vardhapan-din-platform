
import { NextResponse } from "next/server";
import pool from "@/lib/db";

const ALLOWED_LANGUAGES = ["English", "Marathi", "Hindi"];
const PRICE_PER_PDF = 149;

export async function POST(request: Request) {
  let connection;

  try {
    const body = await request.json();

    const { name, mobile, email, selectedLanguages } = body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof mobile !== "string" ||
      !/^[0-9]{10}$/.test(mobile) ||
      typeof email !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !Array.isArray(selectedLanguages) ||
      selectedLanguages.length === 0 ||
      !selectedLanguages.every(
        (language) => ALLOWED_LANGUAGES.includes(language)
      ) ||
      new Set(selectedLanguages).size !== selectedLanguages.length
    ) {
      return NextResponse.json(
        { success: false, message: "Please provide valid customer details and PDF selections." },
        { status: 400 }
      );
    }

    const totalAmount = selectedLanguages.length * PRICE_PER_PDF;

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [customerResult]: any = await connection.execute(
      `INSERT INTO customers (full_name, mobile, email)
       VALUES (?, ?, ?)`,
      [name.trim(), mobile, email.trim().toLowerCase()]
    );

    const customerId = customerResult.insertId;

    const [orderResult]: any = await connection.execute(
      `INSERT INTO orders
       (customer_id, selected_languages, total_amount, payment_status)
       VALUES (?, ?, ?, 'pending')`,
      [customerId, JSON.stringify(selectedLanguages), totalAmount]
    );

    await connection.commit();

    return NextResponse.json({
      success: true,
      message: "Customer and order saved successfully.",
      customerId,
      orderId: orderResult.insertId,
      totalAmount,
      paymentStatus: "pending",
    });
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("Registration API error:", error);

    return NextResponse.json(
      { success: false, message: "Unable to save customer details." },
      { status: 500 }
    );
  } finally {
    connection?.release();
  }
}
