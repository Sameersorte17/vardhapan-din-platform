import pool from "./db";

// Safe to run on every start: existing tables and their data are left alone.
export async function createTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS customers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      full_name VARCHAR(255) NOT NULL,
      mobile VARCHAR(10) NOT NULL,
      email VARCHAR(255) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id INT AUTO_INCREMENT PRIMARY KEY,
      customer_id INT NOT NULL,
      selected_languages JSON NOT NULL,
      total_amount INT NOT NULL,
      payment_status VARCHAR(20) NOT NULL DEFAULT 'pending',
      razorpay_order_id VARCHAR(64),
      razorpay_payment_id VARCHAR(64),
      download_token_hash CHAR(64),
      download_token_expires_at DATETIME,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX (download_token_hash),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    )
  `);
}
