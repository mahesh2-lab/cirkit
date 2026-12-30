import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { usePathname } from "next/navigation";
import { describe, expect, it, vi } from "vitest";
import { TopBar } from "../../TopBar";
import { BETA_3D_VIEW_OPTION } from "../../betaOptions";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams("projectId=demo"),
}));
vi.mock("../../../lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: null }) },
}));

describe("Workspace navigation", () => {
  it("provides View immediately even when the toolbar has not mounted", () => {
    vi.mocked(usePathname).mockReturnValue("/editor");
    const html = renderToStaticMarkup(createElement(TopBar));
    expect(html).toContain('aria-label="View docks and layout"');
    expect(html).toContain('href="/schematic?projectId=demo"');
    expect(html).not.toContain('href="/editor-3d?projectId=demo"');
    expect(html).toContain('href="/components?projectId=demo"');
  });

  it("shows 3D View tab when the beta 3D option is enabled", () => {
    vi.mocked(usePathname).mockReturnValue("/editor");
    const html = renderToStaticMarkup(createElement(TopBar, { betaOptions: [BETA_3D_VIEW_OPTION] }));
    expect(html).toContain('href="/editor-3d?projectId=demo"');
  });

  it.each(["/components", "/schematic", "/editor-3d"])("omits editor dock controls on %s", path => {
    vi.mocked(usePathname).mockReturnValue(path);
    const html = renderToStaticMarkup(createElement(TopBar));
    expect(html).not.toContain('aria-label="View docks and layout"');
    expect(html).toContain('href="/editor?projectId=demo"');
  });
});
