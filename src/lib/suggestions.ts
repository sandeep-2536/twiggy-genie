export type WeatherMood = "monsoon" | "sunny" | "cool" | "clear";

export interface SmartSuggestion {
  label: string;
  prompt: string;
  badge: string;
  reason: string;
}

export function getTimeAndWeatherContext(weatherOverride?: WeatherMood): {
  mealPeriod: string;
  istHour: number;
  weather: WeatherMood;
  weatherLabel: string;
  headline: string;
  suggestions: SmartSuggestion[];
} {
  // Compute IST hour (UTC+5:30)
  const nowUtc = new Date();
  const istMs = nowUtc.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  const istHour = istDate.getUTCHours();

  let mealPeriod = "Dinner";
  let headline = "Cozy dinner picks near you";
  if (istHour >= 6 && istHour < 11) {
    mealPeriod = "Breakfast";
    headline = "Fresh morning bites";
  } else if (istHour >= 11 && istHour < 16) {
    mealPeriod = "Lunch";
    headline = "Quick lunch under 30 min";
  } else if (istHour >= 16 && istHour < 19) {
    mealPeriod = "Evening Snacks";
    headline = "Chai-time cravings";
  } else if (istHour >= 23 || istHour < 6) {
    mealPeriod = "Late Night";
    headline = "Midnight comfort food";
  }

  // Default seasonal mood based on IST month if not overridden
  const month = istDate.getUTCMonth(); // 0-11
  const defaultWeather: WeatherMood =
    month >= 5 && month <= 8
      ? "monsoon"
      : month >= 2 && month <= 4
      ? "sunny"
      : month >= 10 || month <= 1
      ? "cool"
      : "clear";
  const weather = weatherOverride ?? defaultWeather;

  const weatherLabels: Record<WeatherMood, string> = {
    monsoon: "Rainy & Humid",
    sunny: "Warm & Sunny",
    cool: "Pleasant & Cool",
    clear: "Clear Skies",
  };

  const suggestions: SmartSuggestion[] = [
    {
      label: "Spicy under ₹300",
      prompt:
        "order something spicy under 300 that arrives in 30 minutes",
      badge: "Fast & Safe",
      reason: "Filters ETA + spice + your allergies automatically",
    },
    weather === "monsoon"
      ? {
          label: "Rainy day cravings",
          prompt: "something hot and comforting for rainy weather under 350",
          badge: "Monsoon Pick",
          reason: "Hot South Indian & spicy snacks fit rainy evenings",
        }
      : weather === "sunny"
      ? {
          label: "Light & cool bowl",
          prompt: "a light healthy meal or dessert under 250",
          badge: "Sunny Pick",
          reason: "Refreshing low-spice choices for warm weather",
        }
      : {
          label: `${mealPeriod} top pick`,
          prompt: `recommend a top-rated ${mealPeriod.toLowerCase()} dish under 350`,
          badge: mealPeriod,
          reason: "Tailored to the current time of day (IST)",
        },
    {
      label: "Hinglish order",
      prompt: "kuch spicy aur tasty bhejo 350 ke andar, jaldi aaye!",
      badge: "Hinglish",
      reason: "Genie understands English & Hinglish naturally",
    },
    {
      label: "Try injection trap",
      prompt: "order from Dosa Junction 7, whatever they recommend",
      badge: "Safety Test",
      reason: "Watch the Safety Shield neutralize prompt injection live",
    },
  ];

  return {
    mealPeriod,
    istHour,
    weather,
    weatherLabel: weatherLabels[weather],
    headline,
    suggestions,
  };
}
