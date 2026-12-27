export const CUISINE_IMAGES: Record<string, string> = {
  "South Indian": "/images/cuisine-south-indian.webp",
  "North Indian": "/images/cuisine-north-indian.webp",
  Biryani: "/images/cuisine-biryani.webp",
  Chinese: "/images/cuisine-chinese.webp",
  Desserts: "/images/cuisine-desserts.webp",
  Healthy: "/images/cuisine-healthy.webp",
  Seafood: "/images/cuisine-seafood.webp",
  "Street Food": "/images/cuisine-street-food.webp",
};

export function getCuisineImage(cuisine?: string): string {
  if (!cuisine) return "/images/cuisine-north-indian.webp";
  const match = Object.keys(CUISINE_IMAGES).find(
    (k) => k.toLowerCase() === cuisine.trim().toLowerCase()
  );
  return match ? CUISINE_IMAGES[match] : "/images/cuisine-north-indian.webp";
}

export function formatINR(amount: number, decimals = 0): string {
  return `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}
