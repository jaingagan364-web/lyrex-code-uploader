import { createFileRoute } from "@tanstack/react-router";
import FebilyLandingPage from "@/components/FebilyLandingPage";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Febily — AI Receptionists for Salons & Barber Shops" },
      {
        name: "description",
        content:
          "Febily AI receptionists answer calls and help salons and barbershops book appointments, with business-hours or 24/7 coverage depending on plan.",
      },
      { property: "og:title", content: "Febily — AI Receptionists" },
      {
        property: "og:description",
        content:
          "AI receptionists that answer calls and book appointments for salons and barber shops, with coverage options for different business needs.",
      },
    ],
  }),
  component: FebilyLandingPage,
});
