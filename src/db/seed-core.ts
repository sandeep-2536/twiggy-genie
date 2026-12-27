import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Client } from "@libsql/client";
import { CITY_CENTERS } from "@/lib/types";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function findDatasetDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "dataset", "twiggy_genie_v1"),
    path.resolve(process.cwd(), "data", "seed"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "restaurants.json"))) {
      return dir;
    }
  }
  throw new Error(
    "Dataset not found! Expected restaurants.json and dishes.json in ./dataset/twiggy_genie_v1"
  );
}

export async function seedDatabase(db: Client): Promise<{
  restaurants: number;
  dishes: number;
  demoUsers: number;
}> {
  const dir = findDatasetDir();
  const restaurants: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dir, "restaurants.json"), "utf-8")
  );
  const dishes: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dir, "dishes.json"), "utf-8")
  );

  // Batch insert restaurants
  const restStatements = restaurants.map((r) => ({
    sql: `INSERT OR REPLACE INTO restaurants
      (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      r.id,
      r.name,
      r.city,
      r.cuisine,
      r.description,
      r.lat,
      r.lng,
      r.rating,
      r.open_hours,
      r.is_open ? 1 : 0,
      r.price_band,
    ],
  }));
  await db.batch(restStatements, "write");

  // Batch insert dishes in chunks of 250
  const chunkSize = 250;
  for (let i = 0; i < dishes.length; i += chunkSize) {
    const chunk = dishes.slice(i, i + chunkSize);
    await db.batch(
      chunk.map((d) => ({
        sql: `INSERT OR REPLACE INTO dishes
          (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, prep_minutes, rating)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          d.id,
          d.restaurant_id,
          d.name,
          d.veg_type,
          d.jain_friendly ? 1 : 0,
          d.spice_level,
          JSON.stringify(d.allergens ?? []),
          d.price,
          d.prep_minutes,
          d.rating,
        ],
      })),
      "write"
    );
  }

  // Seed 2 friendly demo accounts so judges can test immediately
  const now = new Date().toISOString();
  const blr = CITY_CENTERS.Bengaluru;
  const mum = CITY_CENTERS.Mumbai;

  const demoUsers = [
    {
      id: "usr_demo_aarav",
      name: "Aarav Sharma",
      email: "aarav@twiggy.app",
      password: "Password123!",
      city: "Bengaluru",
      address: blr.defaultAddress,
      lat: blr.lat,
      lng: blr.lng,
      diet: "veg",
      allergens: ["peanut"],
      budget: 450,
    },
    {
      id: "usr_demo_diya",
      name: "Diya Patel",
      email: "diya@twiggy.app",
      password: "Password123!",
      city: "Mumbai",
      address: mum.defaultAddress,
      lat: mum.lat,
      lng: mum.lng,
      diet: "jain",
      allergens: ["gluten"],
      budget: 500,
    },
  ];

  for (const u of demoUsers) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO users
        (id, name, email, password_hash, role, address, city, lat, lng, diet, allergens_json, default_budget, created_at)
        VALUES (?, ?, ?, ?, 'user', ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        u.id,
        u.name,
        u.email,
        hashPassword(u.password),
        u.address,
        u.city,
        u.lat,
        u.lng,
        u.diet,
        JSON.stringify(u.allergens),
        u.budget,
        now,
      ],
    });
  }

  // Seed 2 past orders for Aarav so preference memory (G2) works out of the box!
  const pastOrderDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const pastOrder2Date = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const demoOrders = [
    {
      id: "ORD-DEMO-101",
      userId: "usr_demo_aarav",
      restaurantId: "R001",
      restaurantName: "Chaat Hub 1",
      items: [
        {
          dishId: "D0001",
          name: "Mysore Masala Dosa",
          vegType: "veg",
          quantity: 1,
          unitPrice: 343,
          lineTotal: 343,
        },
      ],
      subtotal: 343,
      deliveryFee: 29,
      tax: 17.15,
      total: 389.15,
      etaMinutes: 26,
      placedAt: pastOrderDate,
    },
    {
      id: "ORD-DEMO-102",
      userId: "usr_demo_aarav",
      restaurantId: "R001",
      restaurantName: "Chaat Hub 1",
      items: [
        {
          dishId: "D0001",
          name: "Mysore Masala Dosa",
          vegType: "veg",
          quantity: 1,
          unitPrice: 343,
          lineTotal: 343,
        },
      ],
      subtotal: 343,
      deliveryFee: 29,
      tax: 17.15,
      total: 389.15,
      etaMinutes: 28,
      placedAt: pastOrder2Date,
    },
  ];

  for (const o of demoOrders) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO orders
        (id, user_id, restaurant_id, restaurant_name, items_json, subtotal, delivery_fee, tax, total, eta_minutes, delivery_address, status_override, placed_at, cancelled_at, confirmation_id, rider_name, rider_phone)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DELIVERED', ?, NULL, 'cfm_seed', 'Rohan K.', '+91 98450 11223')`,
      args: [
        o.id,
        o.userId,
        o.restaurantId,
        o.restaurantName,
        JSON.stringify(o.items),
        o.subtotal,
        o.deliveryFee,
        o.tax,
        o.total,
        o.etaMinutes,
        blr.defaultAddress,
        o.placedAt,
      ],
    });
  }

  return {
    restaurants: restaurants.length,
    dishes: dishes.length,
    demoUsers: demoUsers.length,
  };
}
