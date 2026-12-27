import { ensureDb } from "./client";
import { seedDatabase } from "./seed-core";

async function main() {
  const db = await ensureDb();
  const result = await seedDatabase(db);
  console.log(
    `Seeded Twiggy Genie DB: ${result.restaurants} restaurants, ${result.dishes} dishes, ${result.demoUsers} demo users.`
  );
  console.log("Demo login: aarav@twiggy.app / Password123! (veg, peanut allergy, Bengaluru)");
  console.log("Demo login: diya@twiggy.app / Password123! (jain, gluten allergy, Mumbai)");
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
