// @ts-check
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

const repo = "https://github.com/AliBakhshandeh/logwharf";

export default defineConfig({
  site: "https://alibakhshandeh.github.io",
  base: "/logwharf",
  integrations: [
    starlight({
      title: "logwharf",
      description: "One pino logger for the server and the browser, with redaction and Grafana Loki.",
      logo: { src: "./src/assets/logo.svg" },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: repo }],
      editLink: { baseUrl: `${repo}/edit/main/docs/` },
      lastUpdated: true,
      customCss: ["./src/styles/custom.css"],
      sidebar: [
        { label: "Start here", items: [{ autogenerate: { directory: "start" } }] },
        { label: "Guides", items: [{ autogenerate: { directory: "guides" } }] },
        { label: "Configuration", items: [{ autogenerate: { directory: "configuration" } }] },
        { label: "Reference", items: [{ autogenerate: { directory: "reference" } }] },
        { label: "Security", items: [{ autogenerate: { directory: "security" } }] },
        { label: "Decisions", collapsed: true, items: [{ autogenerate: { directory: "decisions" } }] },
        {
          label: "Project",
          items: [
            { label: "Changelog", link: `${repo}/blob/main/CHANGELOG.md`, attrs: { target: "_blank" } },
            { label: "Contributing", link: `${repo}/blob/main/CONTRIBUTING.md`, attrs: { target: "_blank" } },
          ],
        },
      ],
    }),
  ],
});
