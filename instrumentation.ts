export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { createTables } = await import("./lib/schema");

    try {
      await createTables();
    } catch (error) {
      // Keep the site up; API routes report database errors themselves.
      console.error("Could not create database tables:", error);
    }
  }
}
