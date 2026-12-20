import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AtlasEditorPage } from "./AtlasEditorPage";
import { usePalaceStore, type PalaceStore } from "../store/palaceStore";

// Mock the store
vi.mock("../store/palaceStore");

// jsdom has no layout, so nothing to observe.
vi.stubGlobal("ResizeObserver", class {
  observe() {}
  disconnect() {}
});

function renderOutline() {
  const view = render(<AtlasEditorPage onOpenPalace={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Outline" }));
  return view;
}

describe("AtlasEditorPage - Atlas Hierarchy Editor (#12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    // One object for every call: the network reloads when the palaces change.
    const state = {
      palaces: [
        { id: "p1", name: "Memory Master", atlasPath: "Earth/Europe/Spain" },
        { id: "p2", name: "Learning Palace", atlasPath: "Earth/Europe" },
        { id: "p3", name: "Study Hub", atlasPath: null }, // No path = root
      ],
      nodes: [],
      currentPalace: null,
      openPalace: vi.fn(),
    };
    vi.mocked(usePalaceStore).mockImplementation((selector) => selector(state as unknown as PalaceStore));
  });

  it("should display atlas hierarchy as indented outline", () => {
    renderOutline();
    expect(screen.getByText("Earth")).toBeInTheDocument();
  });

  it("should show nested hierarchy with proper indentation", () => {
    const { container } = renderOutline();
    const outlineItems = container.querySelectorAll("[data-atlas-level]");
    expect(outlineItems.length).toBeGreaterThan(0);
  });

  it("should show collapse/expand controls for branches", () => {
    const { container } = renderOutline();
    const expandButtons = container.querySelectorAll("[data-expand-button]");
    expect(expandButtons.length).toBeGreaterThan(0);
  });

  it("opens on the 3D network, and switches to the 2D map", async () => {
    render(<AtlasEditorPage onOpenPalace={vi.fn()} />);
    expect(screen.getByRole("group", { name: "Atlas network, 3D space" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Choose place Europe" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2D" }));
    expect(screen.getByRole("group", { name: "Atlas network, 2D map" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Choose palace Study Hub" })).toBeInTheDocument();
  });

  it("chooses a node by clicking it or from the list, and opens it only when asked", async () => {
    const user = userEvent.setup();
    const onOpenPalace = vi.fn();
    render(<AtlasEditorPage onOpenPalace={onOpenPalace} />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose palace Study Hub" }));
    expect(screen.getByRole("status")).toHaveTextContent("Study Hub");
    expect(onOpenPalace).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByRole("combobox", { name: "Fly to" }), "Earth (place)");
    expect(screen.getByRole("status")).toHaveTextContent("2 palaces");
    expect(screen.queryByRole("button", { name: "Open palace" })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Fly to" }), "Memory Master");
    await user.click(screen.getByRole("button", { name: "Open palace" }));
    expect(onOpenPalace).toHaveBeenCalledWith("p1");
  });

  it("should render the page without errors", () => {
    render(<AtlasEditorPage onOpenPalace={vi.fn()} />);
    expect(screen.getByText("Atlas Hierarchy")).toBeInTheDocument();
  });
});
