import { describe, expect, it } from "vitest";
import { repositorySidebarWidth } from "@/features/repository/repository-sidebar-width";

describe("repository sidebar width", () => {
  it("keeps the default close to one third of the layout, with the existing normal bounds", () => {
    expect(repositorySidebarWidth(1000, null)).toEqual({
      min: 288,
      max: 560,
      width: 320,
    });
    expect(repositorySidebarWidth(1240, null).width).toBe(384);
  });

  it("fits the sidebar around a 320px content pane as the window narrows", () => {
    expect(repositorySidebarWidth(700, 510)).toEqual({
      min: 288,
      max: 380,
      width: 380,
    });
    expect(repositorySidebarWidth(600, 510)).toEqual({
      min: 280,
      max: 280,
      width: 280,
    });
    expect(repositorySidebarWidth(1240, 510).width).toBe(510);
  });

  it("clamps extreme drag positions to the range before applying the width", () => {
    expect(repositorySidebarWidth(1240, 130).width).toBe(288);
    expect(repositorySidebarWidth(1240, 920).width).toBe(560);
    expect(repositorySidebarWidth(1240, 381.7).width).toBe(382);
  });
});
