import { provideZonelessChangeDetection } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { App } from "./app/app";
import { createProviders } from "./app/core/providers";

async function main(): Promise<void> {
  const path = window.location.pathname.replace(/\/$/, "");
  if (path === "/ui-showcase" || path === "/ui-test" || path === "/markdown-showcase") {
    try {
      if (localStorage.getItem("devpilot-theme") === "light") {
        document.documentElement.dataset["theme"] = "light";
      }
    } catch {
      // Use the default theme if storage is unavailable.
    }
    const page = path === "/markdown-showcase"
      ? (await import("./app/ui/markdown-showcase")).MarkdownShowcase
      : path === "/ui-test"
        ? (await import("./app/ui/ui-test")).UiTest
        : (await import("./app/ui/ui-showcase")).UiShowcase;
    await bootstrapApplication(page, {
      providers: [provideZonelessChangeDetection()],
    });
    return;
  }

  const providers = await createProviders();
  await bootstrapApplication(App, {
    providers: [provideZonelessChangeDetection(), ...providers],
  });
}
main().catch(() => {
  document.body.textContent =
    "DevPilot could not start. Check your connection and reload the page.";
});
