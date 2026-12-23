import { createFileRoute } from "@tanstack/react-router";
import FebilyLandingPage from "@/components/FebilyLandingPage";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Febily — AI Receptionists for Salons & Barber Shops" },
      {
        name: "description",
        content:
          "Febily AI receptionists answer calls and help salons and barbershops book appointments, with call coverage determined by your phone routing.",
      },
      { property: "og:title", content: "Febily — AI Receptionists" },
      {
        property: "og:description",
        content:
          "AI receptionists that answer calls and help salons and barber shops book appointments, with call coverage determined by phone routing.",
      },
    ],
  }),
  component: FebilyLandingPage,
});
