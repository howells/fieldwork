// The calls the compare page prints for the captures that need more than one line.

export const EXTRACT_CODE = `const laptopSpecsSchema = {
  type: "object",
  properties: {
    productName: { type: "string", description: "Official product name" },
    display: {
      type: "string",
      description: "Display diagonal size and aspect ratio or resolution",
    },
    expansionCards: {
      type: "string",
      description: "Number of modular Expansion Card slots",
    },
    maxMemory: {
      type: "string",
      description: "Maximum supported RAM or memory type",
    },
    startingPrice: {
      type: "string",
      description: "Starting price shown on the page with currency",
    },
  },
  required: ["productName"],
};

const { data, fields } = await web.extract("https://frame.work/laptop13", {
  schema: laptopSpecsSchema,
});`;

export const PARSE_CODE = `import { readFile } from "node:fs/promises";
const file = {
  name: "test-document.pdf",
  data: await readFile("test-document.pdf"),
};

const doc = await web.parse(file);`;

export const DECIDE_CODE = `import type { DecisionQuestion } from "@howells/fieldwork-sdk";
const context =
  "Framework Laptop 13 (AMD Ryzen AI 300 Series): 13.5-inch 3:2 display, four user-swappable Expansion Card bays (USB-C, USB-A, HDMI, DisplayPort, Ethernet, SD), user-replaceable battery and DDR5 SO-DIMM memory, and QR-coded fasteners.";

const questions = {
  supportsUsb4: {
    type: "yesno",
    question: "Does the Framework Laptop 13 AMD Ryzen AI 300 support USB4?",
  },
  repairability: {
    type: "choice",
    question: "How repairable is this laptop?",
    choices: [
      "Modular and user-repairable",
      "Partially upgradeable",
      "Sealed and non-repairable",
    ],
  },
  portFlexibility: {
    type: "score",
    question: "Rate port configurability from 1 to 5.",
    scale: {
      1: "Fixed minimal ports",
      3: "Standard fixed port mix",
      5: "User-swappable modular ports",
    },
  },
} satisfies Record<string, DecisionQuestion>;

const { answers, citations } = await web.decide(context, questions);`;
