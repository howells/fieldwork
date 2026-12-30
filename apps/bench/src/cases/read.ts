import type { Assertion, ReadCase } from "../types.ts";

interface Expectations {
  contains: string[];
  notContains?: string[];
  hasHeadings?: boolean;
  minWords?: number;
}

const page = (
  id: string,
  archetype: string,
  url: string,
  expected: Expectations
): ReadCase => {
  const assertions: Assertion[] = expected.contains.map((text) => ({
    text,
    type: "contains",
  }));

  for (const text of expected.notContains ?? []) {
    assertions.push({ text, type: "notContains" });
  }

  if (expected.hasHeadings === true) {
    assertions.push({ type: "hasHeadings" });
  }

  if (expected.minWords !== undefined) {
    assertions.push({ count: expected.minWords, type: "minWords" });
  }

  assertions.push({ type: "noBotWall" });

  return { archetype, assertions, id, suite: "read", url };
};

export const READ_CASES: readonly ReadCase[] = [
  page(
    "r-ref-01",
    "reference",
    "https://en.wikipedia.org/wiki/Shipping_Forecast",
    {
      contains: ["Dogger", "Viking", "FitzRoy"],
      hasHeadings: true,
      minWords: 400,
    }
  ),
  page(
    "r-ref-02",
    "reference",
    "https://en.wikipedia.org/wiki/Neapolitan_pizza",
    {
      contains: ["San Marzano", "mozzarella"],
      hasHeadings: true,
      minWords: 300,
    }
  ),
  page("r-ref-03", "reference", "https://en.wikipedia.org/wiki/Shinkansen", {
    contains: ["Tokaido", "1964"],
    hasHeadings: true,
    minWords: 400,
  }),
  page(
    "r-ref-04",
    "reference",
    "https://en.wikipedia.org/wiki/Svalbard_Global_Seed_Vault",
    {
      contains: ["Spitsbergen", "2008"],
      hasHeadings: true,
      minWords: 300,
    }
  ),
  page(
    "r-food-01",
    "food-wildlife",
    "https://www.kingarthurbaking.com/recipes/no-knead-crusty-white-bread-recipe",
    {
      contains: ["flour", "yeast", "salt", "water"],
      minWords: 150,
      notContains: ["[Sample Link content]"],
    }
  ),
  page(
    "r-food-02",
    "food-wildlife",
    "https://www.bbcgoodfood.com/recipes/tarte-tatin",
    {
      contains: ["apples", "butter", "caramel"],
      minWords: 120,
    }
  ),
  page(
    "r-food-03",
    "food-wildlife",
    "https://www.nationalgeographic.com/animals/mammals/facts/snow-leopard",
    {
      contains: ["snow leopard", "Panthera uncia"],
      minWords: 100,
    }
  ),
  page(
    "r-cult-01",
    "culture-museums",
    "https://www.artic.edu/artworks/27992/a-sunday-on-la-grande-jatte-1884",
    {
      contains: ["Georges Seurat", "1884"],
      minWords: 80,
    }
  ),
  page(
    "r-cult-02",
    "culture-museums",
    "https://science.nasa.gov/mission/voyager/voyager-1/",
    {
      contains: ["1977", "interstellar"],
      minWords: 150,
    }
  ),
  page(
    "r-cult-03",
    "culture-museums",
    "https://openlibrary.org/works/OL66554W/Pride_and_Prejudice",
    {
      contains: ["Pride and Prejudice", "Jane Austen"],
      minWords: 60,
    }
  ),
  page(
    "r-cult-04",
    "culture-museums",
    "https://www.rottentomatoes.com/m/in_the_mood_for_love_2001",
    {
      contains: ["In the Mood for Love", "Wong"],
      minWords: 80,
    }
  ),
  page(
    "r-data-01",
    "public-data-dynamic",
    "https://www.gutenberg.org/ebooks/1342",
    {
      contains: ["Jane Austen", "1342", "English"],
      minWords: 60,
    }
  ),
  page(
    "r-data-02",
    "public-data-dynamic",
    "https://ourworldindata.org/co2-emissions",
    {
      contains: ["CO2", "emissions"],
      hasHeadings: true,
      minWords: 200,
    }
  ),
  page(
    "r-data-03",
    "public-data-dynamic",
    "https://www.worldbank.org/en/topic/climatechange/overview",
    {
      contains: ["climate", "World Bank"],
      minWords: 150,
    }
  ),
  page(
    "r-data-04",
    "public-data-dynamic",
    "https://www.bbc.com/weather/2643743",
    {
      contains: ["London"],
      minWords: 50,
    }
  ),
  page("r-hard-01", "bot-checked", "https://www.imdb.com/title/tt0050083/", {
    contains: ["12 Angry Men", "1957"],
  }),
  page(
    "r-hard-02",
    "bot-checked",
    "https://www.discogs.com/master/5460-Miles-Davis-Kind-Of-Blue",
    {
      contains: ["Miles Davis", "Kind of Blue"],
    }
  ),
  page(
    "r-hard-03",
    "bot-checked",
    "https://www.metmuseum.org/art/collection/search/436535",
    {
      contains: ["Vincent van Gogh", "Wheat Field"],
    }
  ),
  page(
    "r-pdf-01",
    "pdf-url",
    "https://constitutioncenter.org/media/files/constitution.pdf",
    {
      contains: ["We the People", "Article"],
      minWords: 500,
    }
  ),
  page(
    "r-pdf-02",
    "pdf-url",
    "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
    {
      contains: ["Dummy PDF file"],
    }
  ),
];
