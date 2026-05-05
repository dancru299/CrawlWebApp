import { faker } from "@faker-js/faker";

import { type DatasetType, type JsonObject } from "@/lib/types";
import { clamp, deriveSchema, sanitizeObject, textToSlug } from "@/lib/utils";

interface MockDataset {
  type: DatasetType;
  items: JsonObject[];
  schema: Record<string, string>;
}

export function inferDatasetType(context: { title: string; description: string; url: string }): DatasetType {
  const haystack = `${context.title} ${context.description} ${context.url}`.toLowerCase();

  if (/(shop|store|product|cart|price|sale|sku|ecommerce|catalog)/.test(haystack)) {
    return "ecommerce";
  }

  if (/(career|job|hiring|recruit|vacancy|position)/.test(haystack)) {
    return "jobs";
  }

  if (/(event|festival|conference|summit|meetup|webinar)/.test(haystack)) {
    return "events";
  }

  if (/(blog|article|news|press|story|editorial|journal)/.test(haystack)) {
    return "content";
  }

  return "generic";
}

export function generateMockDataset(params: {
  type: DatasetType;
  title: string;
  url: string;
  recordCount: number;
}): MockDataset {
  const safeCount = clamp(params.recordCount, 3, 50);
  const items = Array.from({ length: safeCount }, (_, index) =>
    generateItem(params.type, params.title, params.url, index),
  );

  return {
    type: params.type,
    items,
    schema: deriveSchema(items),
  };
}

function generateItem(type: DatasetType, title: string, url: string, index: number): JsonObject {
  switch (type) {
    case "ecommerce":
      return sanitizeObject({
        name: faker.commerce.productName(),
        price: faker.number.int({ min: 25, max: 2400 }),
        category: faker.commerce.department(),
        sku: faker.string.alphanumeric(10).toUpperCase(),
        inStock: faker.datatype.boolean(0.8),
        image: faker.image.urlPicsumPhotos({ width: 640, height: 480 }),
        url: `${url.replace(/\/$/, "")}/products/${textToSlug(faker.commerce.product())}-${index + 1}`,
      });
    case "jobs":
      return sanitizeObject({
        title: faker.person.jobTitle(),
        company: faker.company.name(),
        location: `${faker.location.city()}, ${faker.location.country()}`,
        salary: faker.number.int({ min: 900, max: 4500 }),
        employmentType: faker.helpers.arrayElement(["full-time", "part-time", "contract", "remote"]),
        postedAt: faker.date.recent({ days: 30 }).toISOString(),
        applyUrl: `${url.replace(/\/$/, "")}/jobs/${faker.string.uuid()}`,
      });
    case "events":
      return sanitizeObject({
        name: `${faker.company.buzzVerb()} ${faker.company.buzzNoun()} summit`,
        startDate: faker.date.soon({ days: 60 }).toISOString(),
        venue: faker.company.name(),
        location: `${faker.location.city()}, ${faker.location.country()}`,
        ticketPrice: faker.number.int({ min: 0, max: 350 }),
        registrationUrl: `${url.replace(/\/$/, "")}/events/${faker.string.uuid()}`,
      });
    case "content":
      return sanitizeObject({
        title: faker.lorem.sentence({ min: 4, max: 8 }),
        excerpt: faker.lorem.paragraph({ min: 1, max: 2 }),
        author: faker.person.fullName(),
        category: faker.helpers.arrayElement(["engineering", "product", "design", "growth"]),
        publishedAt: faker.date.recent({ days: 180 }).toISOString(),
        image: faker.image.urlPicsumPhotos({ width: 1280, height: 720 }),
        url: `${url.replace(/\/$/, "")}/stories/${textToSlug(faker.lorem.words({ min: 3, max: 5 }))}`,
      });
    case "generic":
    default:
      return sanitizeObject({
        name: `${title || "Dataset"} item ${index + 1}`,
        summary: faker.company.catchPhrase(),
        tag: faker.helpers.arrayElement(["primary", "secondary", "featured", "archived"]),
        url: `${url.replace(/\/$/, "")}/items/${index + 1}`,
      });
  }
}
