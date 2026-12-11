import type { ServiceCategory, WebsiteCategoryId } from "@/types/models";

/*
 * TUKASA SALON SERVICE MENU — Chembur, Mumbai (services.pdf)
 * Canonical menu copied verbatim from Tukasa-Salon website catalogue
 * to keep slugs, service names, INR prices, and durations 1:1 aligned.
 */

type Row = [label: string, price: number, minutes: number];
type Group = {
  group: string;
  crmCategory: ServiceCategory;
  rows: Row[];
  prefix?: string;
};

const MENU: Record<WebsiteCategoryId, Group[]> = {
  hair: [
    {
      group: "Men's haircut",
      crmCategory: "HAIRCUT",
      rows: [
        ["Men's haircut", 299, 30],
        ["Clean shave / beard styling", 199, 20],
      ],
    },
    {
      group: "Women's haircut",
      crmCategory: "HAIRCUT",
      rows: [
        ["Basic haircut", 300, 30],
        ["Basic layer haircut", 450, 45],
        ["Reversed graduation haircut", 599, 45],
        ["Graduation layered haircut", 650, 45],
        ["Diamond haircut", 699, 45],
        ["Butterfly haircut", 750, 60],
        ["Half moon haircut", 899, 60],
        ["Multi layer haircut", 999, 60],
        ["Feather haircut", 799, 60],
      ],
    },
    {
      group: "Hair wash with conditioner · Men",
      crmCategory: "HAIR_SPA",
      rows: [["Men's hair wash", 199, 20]],
    },
    {
      group: "Hair wash with conditioner · Women",
      crmCategory: "HAIR_SPA",
      rows: [
        ["Women's hair wash", 499, 30],
        ["Keratin wash", 599, 30],
        ["Botox wash", 699, 30],
        ["Nanoplastia wash", 750, 30],
        ["Dandruff wash", 650, 30],
      ],
    },
    {
      group: "Blow dry",
      prefix: "Blow dry",
      crmCategory: "HAIR_SPA",
      rows: [
        ["Hair up to neck", 350, 30],
        ["Hair up to shoulder", 450, 40],
        ["Hair below shoulder", 550, 45],
        ["Hair up to waist", 650, 60],
      ],
    },
    {
      group: "Ironing / tong",
      prefix: "Ironing / tong",
      crmCategory: "HAIR_SPA",
      rows: [
        ["Hair up to neck", 400, 40],
        ["Hair up to shoulder", 500, 45],
        ["Hair below shoulder", 600, 60],
        ["Hair up to waist", 700, 75],
      ],
    },
    {
      group: "Hairstyle",
      crmCategory: "HAIR_SPA",
      rows: [
        ["Normal hairstyle", 750, 45],
        ["Hairstyle with switch", 1200, 60],
      ],
    },
    {
      group: "Head massage",
      prefix: "Head massage",
      crmCategory: "MASSAGE_BODY",
      rows: [
        ["For women", 500, 30],
        ["For men", 500, 30],
      ],
    },
    {
      group: "Hair spa",
      crmCategory: "HAIR_SPA",
      rows: [
        ["L'Oréal hair spa", 1200, 60],
        ["La'Well hair spa", 1000, 60],
        ["Be Royal protein hair spa", 2000, 75],
        ["Felps hair spa", 2500, 75],
        ["B.T.C. Silk & Shine", 1500, 60],
        ["L'Oréal Absolute hair spa", 1200, 60],
      ],
    },
    {
      group: "Olaplex spa",
      prefix: "Olaplex spa",
      crmCategory: "HAIR_SPA",
      rows: [
        ["For men", 1399, 60],
        ["Women · Hair up to neck", 1999, 60],
        ["Women · Hair up to shoulder", 2499, 75],
        ["Women · Hair below shoulder", 2999, 90],
        ["Women · Hair up to waist", 3999, 105],
      ],
    },
    {
      group: "Hair treatments",
      crmCategory: "HAIR_SPA",
      rows: [
        ["Power dose treatment", 1100, 45],
        ["Dandruff treatment", 1300, 60],
        ["Repair Lipidium treatment", 1200, 60],
        ["Pro keratin treatment", 1700, 60],
        ["Aminexil treatment", 1600, 45],
        ["Vitamino treatment", 1400, 60],
        ["Hair fall treatment", 2000, 60],
      ],
    },
    {
      group: "Hair colour · Men",
      prefix: "Men's colour",
      crmCategory: "HAIR_COLOR",
      rows: [
        ["Head", 699, 45],
        ["Beard", 399, 30],
        ["Colour streak", 299, 30],
        ["Highlights", 1199, 90],
      ],
    },
    {
      group: "Hair colour · Women · Global colour",
      prefix: "Global colour",
      crmCategory: "HAIR_COLOR",
      rows: [
        ["Hair up to neck", 3150, 90],
        ["Hair up to shoulder", 4400, 105],
        ["Hair below shoulder", 5700, 120],
        ["Hair up to waist", 6900, 150],
      ],
    },
    {
      group: "Hair colour · Women · Streaks & touch-ups",
      crmCategory: "HAIR_COLOR",
      rows: [
        ["Colour streak", 380, 30],
        ["INOA touch-up (two inches)", 1550, 60],
        ["INOA touch-up (four inches)", 1750, 75],
        ["Majirel touch-up (two inches)", 900, 60],
        ["Majirel touch-up (four inches)", 1200, 75],
      ],
    },
    {
      group: "Balayage / ombré",
      prefix: "Balayage / ombré",
      crmCategory: "HAIR_COLOR",
      rows: [
        ["Hair up to shoulder", 4000, 150],
        ["Hair below shoulder", 4500, 180],
        ["Hair up to waist", 5500, 210],
      ],
    },
    {
      group: "Hair smoothening & botox · Pre-lightening",
      prefix: "Pre-lightening",
      crmCategory: "HAIR_COLOR",
      rows: [
        ["Hair up to neck", 3150, 90],
        ["Hair up to shoulder", 4400, 105],
        ["Hair below shoulder", 5500, 120],
        ["Hair up to waist", 6250, 150],
        ["For men", 1250, 60],
      ],
    },
    {
      group: "Protein reinforce treatment · Botox",
      prefix: "Botox",
      crmCategory: "HAIR_SPA",
      rows: [
        ["Hair up to neck", 4999, 150],
        ["Hair up to shoulder", 6999, 180],
        ["Hair below shoulder", 9999, 210],
        ["Hair up to waist", 10999, 240],
      ],
    },
    {
      group: "Pro Keratin Shine Smooth",
      prefix: "Pro Keratin Shine Smooth",
      crmCategory: "HAIR_SPA",
      rows: [
        ["Hair up to neck", 3150, 150],
        ["Hair up to shoulder", 3750, 180],
        ["Hair below shoulder", 5500, 210],
        ["Hair up to waist", 7500, 240],
      ],
    },
    {
      group: "Pro Keratin Shine Bond",
      prefix: "Pro Keratin Shine Bond",
      crmCategory: "HAIR_SPA",
      rows: [
        ["Hair up to neck", 4400, 150],
        ["Hair up to shoulder", 7500, 180],
        ["Hair below shoulder", 9400, 210],
        ["Hair up to waist", 10650, 240],
      ],
    },
    {
      group: "Straightening & smoothening",
      crmCategory: "HAIR_SPA",
      rows: [
        ["Rebonding", 7000, 240],
        ["Smoothening", 4000, 180],
        ["Flora", 4500, 180],
        ["Nanoplastia", 6000, 210],
        ["Straightening", 5500, 210],
      ],
    },
  ],

  beauty: [
    {
      group: "Facial · Classic",
      crmCategory: "FACIAL_SKINCARE",
      rows: [
        ["Aroma clean-up facial", 999, 45],
        ["Shehnaz normal facial", 1299, 60],
        ["VLCC facial", 1099, 60],
        ["Rich Feel facial", 1299, 60],
        ["Lotus facial", 1399, 60],
        ["Acne facial", 1599, 60],
      ],
    },
    {
      group: "Facial · Premium",
      crmCategory: "FACIAL_SKINCARE",
      rows: [
        ["Shehnaz Gold facial", 1799, 75],
        ["Shehnaz Diamond facial", 1999, 75],
        ["O3+ facial", 1999, 75],
        ["O3 Shine Glow facial", 2999, 75],
        ["Korean Glass facial", 1999, 75],
      ],
    },
    {
      group: "Facial · Advanced",
      crmCategory: "FACIAL_SKINCARE",
      rows: [
        ["Advance Korean Glass facial", 4499, 90],
        ["Hydra facial", 3999, 90],
        ["Advance facial", 6999, 90],
      ],
    },
    {
      group: "Clean-up · Normal",
      crmCategory: "FACIAL_SKINCARE",
      rows: [
        ["Aroma clean-up", 699, 45],
        ["Shehnaz clean-up", 799, 45],
        ["VLCC clean-up", 899, 45],
        ["Rich Feel clean-up", 999, 45],
        ["Lotus clean-up", 999, 45],
      ],
    },
    {
      group: "Clean-up · Advanced",
      crmCategory: "FACIAL_SKINCARE",
      rows: [
        ["Shehnaz Gold clean-up", 1099, 60],
        ["Shehnaz Diamond clean-up", 1299, 60],
        ["O3+ clean-up", 1599, 60],
        ["Korean clean-up", 1699, 60],
        ["Acne clean-up", 1299, 60],
        ["Glow Up de-tan clean-up", 1599, 60],
        ["Glow Up skin body tanning", 1999, 90],
      ],
    },
    {
      group: "De-tan",
      crmCategory: "FACIAL_SKINCARE",
      rows: [
        ["Raaga de-tan", 600, 30],
        ["O3 Plus de-tan", 800, 30],
        ["Nature's de-tan", 599, 30],
        ["Dr. Rashel de-tan", 699, 30],
        ["Oxiglow de-tan", 799, 30],
        ["Hands de-tan", 599, 30],
        ["Legs de-tan", 999, 45],
        ["Full body de-tan", 2499, 90],
      ],
    },
    {
      group: "Bleach",
      prefix: "Bleach",
      crmCategory: "FACIAL_SKINCARE",
      rows: [
        ["Oxy Life", 399, 30],
        ["Oxygen", 499, 30],
        ["La'Well", 599, 30],
        ["Rich Feel", 499, 30],
        ["Nature's Gold", 599, 30],
        ["VLCC Diamond", 599, 30],
        ["Body bleach", 1999, 90],
      ],
    },
    {
      group: "Threading",
      prefix: "Threading",
      crmCategory: "WAXING_THREADING",
      rows: [
        ["Eyebrow", 50, 10],
        ["Upper lips", 30, 5],
        ["Forehead", 30, 5],
        ["Chin", 30, 5],
        ["Side locks", 60, 10],
      ],
    },
    {
      group: "Normal waxing",
      prefix: "Normal wax",
      crmCategory: "WAXING_THREADING",
      rows: [
        ["Chin", 50, 10],
        ["Upper lips", 50, 10],
        ["Side locks", 100, 10],
        ["Forehead", 50, 10],
        ["Face", 200, 20],
        ["Underarms", 150, 15],
        ["Hands", 250, 20],
        ["Legs", 300, 30],
        ["Back", 250, 20],
        ["Front", 250, 20],
        ["Full body", 999, 75],
      ],
    },
    {
      group: "Charcoal wax",
      prefix: "Charcoal wax",
      crmCategory: "WAXING_THREADING",
      rows: [
        ["Hands with underarms", 799, 30],
        ["Legs", 899, 30],
        ["Underarms", 299, 15],
        ["Full body", 2499, 90],
      ],
    },
    {
      group: "Rica wax",
      prefix: "Rica wax",
      crmCategory: "WAXING_THREADING",
      rows: [
        ["Chin", 99, 10],
        ["Upper lips", 99, 10],
        ["Side locks", 199, 10],
        ["Forehead", 99, 10],
        ["Face", 499, 20],
        ["Underarms", 299, 15],
        ["Hands", 599, 25],
        ["Legs", 699, 35],
        ["Back", 499, 20],
        ["Front", 499, 20],
        ["Full body", 2399, 90],
      ],
    },
    {
      group: "Bean wax",
      prefix: "Bean wax",
      crmCategory: "WAXING_THREADING",
      rows: [
        ["Chin", 149, 10],
        ["Upper lips", 149, 10],
        ["Forehead", 149, 10],
        ["Side locks", 299, 15],
        ["Face", 799, 25],
      ],
    },
    {
      group: "Roll-on wax",
      prefix: "Roll-on wax",
      crmCategory: "WAXING_THREADING",
      rows: [
        ["Full hands with underarms", 999, 30],
        ["Full legs", 1199, 40],
        ["Back", 499, 20],
        ["Front", 499, 20],
        ["Full body", 2999, 90],
      ],
    },
    {
      group: "Massage & body",
      crmCategory: "MASSAGE_BODY",
      rows: [
        ["Head massage", 499, 30],
        ["Hands massage", 399, 20],
        ["Foot massage", 499, 30],
        ["Back massage", 499, 30],
        ["Body massage", 1200, 60],
        ["Body spa", 2500, 90],
        ["Body Shine Glow", 3000, 90],
        ["Body polishing", 2000, 90],
      ],
    },
  ],

  makeup: [
    {
      group: "Makeup",
      crmCategory: "MAKEUP_BRIDAL",
      rows: [
        ["Day makeup", 1500, 60],
        ["Night makeup", 2000, 75],
        ["Waterproof makeup", 3000, 90],
        ["Smokey eyes", 800, 30],
        ["Saree draping", 300, 20],
        ["Bridal makeup", 7000, 150],
      ],
    },
    {
      group: "Bridal packages",
      crmCategory: "MAKEUP_BRIDAL",
      rows: [
        ["Bridal package", 13000, 180],
        ["Pre full bridal package", 15000, 210],
        ["Full bridal package", 20000, 240],
      ],
    },
  ],

  nails: [
    {
      group: "Manicure · Classic",
      crmCategory: "NAILS",
      rows: [
        ["Normal manicure", 499, 30],
        ["Aroma manicure", 599, 40],
        ["Lotus manicure", 699, 40],
        ["VLCC manicure", 749, 40],
        ["Nature's manicure", 799, 45],
      ],
    },
    {
      group: "Manicure · Premium",
      crmCategory: "NAILS",
      rows: [
        ["Bio Reach manicure", 899, 45],
        ["Raaga manicure", 999, 50],
        ["O3 Plus Bubblegum manicure", 1099, 50],
      ],
    },
    {
      group: "Pedicure · Classic",
      crmCategory: "NAILS",
      rows: [
        ["Normal pedicure", 599, 40],
        ["Aroma pedicure", 699, 45],
        ["Lotus pedicure", 799, 45],
        ["VLCC pedicure", 849, 45],
        ["Nature's pedicure", 899, 50],
      ],
    },
    {
      group: "Pedicure · Premium",
      crmCategory: "NAILS",
      rows: [
        ["Raaga pedicure", 1099, 60],
        ["O3 Plus Bubblegum pedicure", 1299, 60],
      ],
    },
    {
      group: "Nail art",
      crmCategory: "NAILS",
      rows: [
        ["Gel nail paint", 300, 30],
        ["Extension", 1000, 90],
        ["Toe gel nail polish", 3000, 45],
        ["Basic gel or acrylic extension", 900, 90],
      ],
    },
  ],
};

const SIGNATURE: Record<WebsiteCategoryId, string[]> = {
  hair: [
    "Women's haircut|Butterfly haircut",
    "Hair spa|L'Oréal hair spa",
    "Pro Keratin Shine Smooth|Hair up to neck",
  ],
  beauty: [
    "Facial · Premium|Korean Glass facial",
    "Facial · Advanced|Hydra facial",
    "Threading|Eyebrow",
  ],
  makeup: ["Makeup|Night makeup", "Makeup|Bridal makeup", "Makeup|Saree draping"],
  nails: [
    "Nail art|Gel nail paint",
    "Manicure · Classic|Normal manicure",
    "Pedicure · Classic|Normal pedicure",
  ],
};

function makeSlug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export interface WebsiteMenuSeedItem {
  slug: string;
  websiteCategoryId: WebsiteCategoryId;
  category: ServiceCategory;
  group: string;
  label: string;
  name: string;
  durationMinutes: number;
  bufferTimeMinutes: number;
  price: number;
  priceFrom: boolean;
  signature: boolean;
  itemKind: "SERVICE" | "ADDON";
  isActive: boolean;
}

export const WEBSITE_MENU_SERVICES: WebsiteMenuSeedItem[] = (() => {
  const out: WebsiteMenuSeedItem[] = [];
  const used = new Set<string>();

  for (const [categoryId, groups] of Object.entries(MENU) as [WebsiteCategoryId, Group[]][]) {
    for (const g of groups) {
      for (const [label, price, durationMinutes] of g.rows) {
        const name = g.prefix ? `${g.prefix} · ${label}` : label;
        let slug = makeSlug(`${categoryId}-${g.prefix ?? g.group}-${label}`);
        for (let n = 2; used.has(slug); n++) {
          slug = `${slug.slice(0, 57)}-${n}`;
        }
        used.add(slug);

        out.push({
          slug,
          websiteCategoryId: categoryId,
          category: g.crmCategory,
          group: g.group,
          label,
          name,
          durationMinutes,
          bufferTimeMinutes: 0,
          price,
          priceFrom: false,
          signature: Boolean(SIGNATURE[categoryId]?.includes(`${g.group}|${label}`)),
          itemKind: "SERVICE",
          isActive: true,
        });
      }
    }
  }

  return out;
})();
