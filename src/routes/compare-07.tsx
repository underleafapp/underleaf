import { createFileRoute } from "@tanstack/react-router"

import CompareUILib from "@/components/shadcn-studio/blocks/compare-07/compare-07"

const comparisonData = {
  column1Header: {
    title: "Underleaf",
  },
  column2Header: {
    title: "Overleaf",
  },
  features: [
    {
      name: "Speed",
      column1: "Instant preview — compiles in your browser as you work",
      column2: "Takes 5–30 seconds on their servers",
    },
    {
      name: "Getting Started",
      column1: "Just drag and drop blocks. No setup needed",
      column2: "You have to learn LaTeX before you can write anything",
    },
    {
      name: "Pricing",
      column1: "Free tier included, Premium at ₹99/mo with 7-day free trial",
      column2: "Limited free plan, Pro at $15/mo",
    },
    {
      name: "Design & Layout",
      column1: "Drag blocks to arrange. Add covers, code, images, charts",
      column2: "You write code to control the layout",
    },
    {
      name: "Built-in AI",
      column1: "AI agent included that writes, edits, and rearranges for you",
      column2: "No AI features available",
    },
    {
      name: "Templates",
      column1: "Custom covers and block-based layouts you can mix and match",
      column2: "Huge library of academic LaTeX templates",
    },
    {
      name: "Export",
      column1: "Clean, beautiful PDFs with great typography",
      column2: "PDF only",
    },
    {
      name: "Working Offline",
      column1: "Saves to your browser. Works without internet",
      column2: "Requires internet to use",
    },
    {
      name: "Collaboration",
      column1: "Coming soon — local-first with cloud sync on the way",
      column2: "Real-time editing with others",
    },
    {
      name: "Best For",
      column1: "Students who want great-looking PDFs fast and without the headache",
      column2: "Researchers who already know LaTeX",
    },
  ],
}

const ComparePage = () => {
  return <CompareUILib data={comparisonData} />
}

export const Route = createFileRoute("/compare-07")({
  component: ComparePage,
})
