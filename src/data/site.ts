export const SITE = {
  name: "Paulius Čepovič",
  role: "Senior Software Engineer",
  location: "Kaunas, Lithuania",
  description:
    "Paulius Čepovič, senior software engineer in Kaunas, Lithuania. Projects, how they're built, and things I've learned along the way.",
  links: {
    linkedin: "https://www.linkedin.com/in/pauliuscepovic/",
    github: "https://github.com/NaiKiDEV",
  },
} as const;

export const FEATURED = ["commiq-editor", "commiq", "where-sunny"] as const;

export interface PrivateWork {
  title: string;
  text: string;
  stack: readonly string[];
}

export const PRIVATE_WORK: readonly PrivateWork[] = [
  {
    title: "Internal tools platform",
    text: "A desktop shell that gives a company's internal tools shared sign-in, permissions and design. I built the first tool on it, meeting transcription that runs entirely on your own machine.",
    stack: ["Rust", "whisper.cpp", "TypeScript"],
  },
  {
    title: "Price comparison for an online retailer",
    text: "The public site, and a service that matches products from partner shops' feeds to the catalogue. When it isn't sure about a match, it asks a person instead of guessing.",
    stack: ["Next.js", "TypeScript", "AWS", "Python"],
  },
];
