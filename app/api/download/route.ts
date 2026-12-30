
import { NextResponse } from "next/server";
import crypto from "crypto";
import path from "path";
import { readFile } from "fs/promises";
import pool from "@/lib/db";

const PDF_FILES: Record<string, string> = {
  English: "english.pdf",
  Marathi: "marathi.pdf",
  Hindi: "hindi.pdf",
};

export async function POST(request: Request) {
  try {
    const { downloadToken, language } = await request.json();

    if (
      typeof downloadToken !== "string" ||
      !/^[a-f0-9]{64}$/.test(downloadToken) ||
      typeof language !== "string" ||
      !Object.prototype.hasOwnProperty.call(PDF_FILES, language)
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid download request." },
        { status: 400 }
      );
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(downloadToken)
      .digest("hex");

    const [rows]: any = await pool.execute(
      `SELECT selected_languages
       FROM orders
       WHERE download_token_hash = ?
         AND payment_status = 'paid'
         AND download_token_expires_at > NOW()
       LIMIT 1`,
      [tokenHash]
    );

    if (rows.length === 0) {
      return NextResponse.json(
        { success: false, message: "Download access is invalid or expired." },
        { status: 403 }
      );
    }

    let selectedLanguages = rows[0].selected_languages;

    if (typeof selectedLanguages === "string") {
      selectedLanguages = JSON.parse(selectedLanguages);
    }

    if (
      !Array.isArray(selectedLanguages) ||
      !selectedLanguages.includes(language)
    ) {
      return NextResponse.json(
        { success: false, message: "This PDF was not included in your purchase." },
        { status: 403 }
      );
    }

    const filePath = path.join(
      process.cwd(),
      "private-pdfs",
      PDF_FILES[language]
    );

    const pdfBuffer = await readFile(filePath);

    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${PDF_FILES[language]}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("PDF download error:", error);

    return NextResponse.json(
      { success: false, message: "Unable to download the PDF." },
      { status: 500 }
    );
  }
}
