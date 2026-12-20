import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AtlasEditorPage } from "./AtlasEditorPage";
import { startReviewAt } from "../app/reviewNavigation";
import { buildDueQueue, type DueQueueSnapshot } from "../domain/services/dueQueue";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { usePalaceStore, type PalaceStore } from "../store/palaceStore";

// Mock the store
vi.mock("../store/palaceStore");
vi.mock("../app/reviewNavigation");

const review = vi.hoisted(() => ({ snapshots: [] as unknown[], queue: {} as unknown }));
vi.mock("./hooks/useDueQueue", () => ({ useDueQueue: () => review, invalidateDueQueueCache: () => {} }));

/** A palace with one stop per review time, all on one route. */
function reviewed(id: string, nextReviewAts: string[]) {
  return {
    palace: { id, name: id, atlasPath: null },
    routes: [{ id: `${id}-route`, name: "Route" }],
    nodes: [],
    loci: nextReviewAts.map((nextReviewAt, i) => ({
      id: `${id}-stop${i}`, palaceId: id, routeId: `${id}-route`, nodeId: `${id}-node${i}`, label: "", orderIndex: i,
      nextReviewAt, lastReviewedAt: "2026-01-01T00:00:00.000Z", interval: 5, repetitions: 2,
    })),
  } as unknown as DueQueueSnapshot;
}

const ratedEvent = (palaceId: string, rating: string) => ({
  id: `${palaceId}-${rating}`, eventType: "walk_recall_rated", eventGroup: "review", sessionId: "s", palaceId,
  routeId: `${palaceId}-route`, nodeId: `${palaceId}-node0`, createdAt: "2026-01-01T00:00:00.000Z",
  payloadJson: JSON.stringify({ rating, locusId: `${palaceId}-stop0`, slot: null }),
});

function setReview(snapshots: DueQueueSnapshot[]) {
  review.snapshots = snapshots;
  review.queue = buildDueQueue(snapshots);
}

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
  let state: object;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    setReview([]);
    // One object for every call: the network reloads when the palaces change.
    state = {
      palaces: [
        { id: "p1", name: "Memory Master", atlasPath: "Earth/Europe/Spain" },
        { id: "p2", name: "Learning Palace", atlasPath: "Earth/Europe" },
        { id: "p3", name: "Study Hub", atlasPath: null }, // No path = root
      ],
      nodes: [],
      analyticsEvents: [ratedEvent("p1", "again"), ratedEvent("p2", "easy")],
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

  it("marks palaces with reviews due and weak recall, and starts the most overdue review", async () => {
    const user = userEvent.setup();
    const later = "2999-01-01T00:00:00.000Z";
    setReview([
      reviewed("p1", [later]), // rated Again, nothing due
      reviewed("p2", ["2026-02-02T00:00:00.000Z", "2026-02-01T00:00:00.000Z", later]),
      reviewed("p3", [later]), // never rated: unknown, so not weak
    ]);
    render(<AtlasEditorPage onOpenPalace={vi.fn()} />);
    const weak = await screen.findByRole("button", { name: "Choose palace Memory Master, weak recall" });
    expect(screen.getByRole("button", { name: "Choose palace Study Hub" })).toBeInTheDocument();
    expect(screen.getAllByTestId("atlas-due")).toHaveLength(1);

    fireEvent.click(weak);
    expect(screen.getByRole("status")).toHaveTextContent(/strength \d+ \((weak|critical)\)/);
    expect(screen.queryByRole("button", { name: "Review now" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Choose palace Learning Palace, 2 due/ }));
    expect(screen.getByRole("status")).toHaveTextContent("2 due");
    await user.click(screen.getByRole("button", { name: "Review now" }));
    expect(startReviewAt).toHaveBeenCalledWith(expect.objectContaining({ palaceId: "p2", locusId: "p2-stop1" }));
  });

  it("points links at their target, marks mix-ups, and lights up the chosen node's links", async () => {
    const user = userEvent.setup();
    const ids = ["a", "b", "c", "d"];
    const link = (sourceNodeId: string, targetNodeId: string, kind = "") => ({ id: sourceNodeId + targetNodeId, sourceNodeId, targetNodeId, kind });
    const load = vi.spyOn(getPalaceRepository(), "loadPalace").mockImplementation(
      async (id) =>
        (id === "p3"
          ? {
              nodes: ids.map((n) => ({ id: n, objectId: n, title: `Node ${n}`, content: "" })),
              canvasObjects: ids.map((n, i) => ({ id: n, x: i * 300, y: 0, width: 180, height: 100 })),
              edges: [link("a", "b"), link("b", "c", "confusion"), link("c", "d")],
            }
          : null) as never,
    );
    vi.stubGlobal("matchMedia", () => ({ matches: true })); // reduced motion: arrive at once
    try {
      render(<AtlasEditorPage onOpenPalace={vi.fn()} />);
      await screen.findByRole("button", { name: "Choose palace Study Hub" });
      await user.selectOptions(screen.getByRole("combobox", { name: "Fly to" }), "Study Hub");
      await user.click(screen.getByRole("button", { name: "Go inside" }));
      const links = (selector: string) => [...screen.getByTestId("atlas-inside").querySelectorAll(selector)];
      expect(links('[data-atlas-link="cast"][marker-end]')).toHaveLength(2);
      expect(links('[data-atlas-link="confusion"][stroke-dasharray]:not([marker-end])')).toHaveLength(1);
      expect(links("[data-chosen]")).toHaveLength(0);
      expect(screen.getByText(/Orange dashes: nodes you mix up/)).toBeInTheDocument();

      await user.selectOptions(screen.getByRole("combobox", { name: "Node in Study Hub" }), "Node b");
      expect(links("[data-chosen]").map((line) => line.getAttribute("data-atlas-link"))).toEqual(["cast", "confusion"]);
      expect(screen.getByRole("button", { name: "Choose node Node a, linked" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Choose node Node c, mixed up" })).toBeInTheDocument();
    } finally {
      load.mockRestore();
      vi.stubGlobal("matchMedia", undefined);
    }
  });

  it("flies through the due reviews a palace at a time, hiding each node until Reveal", async () => {
    const rateDueStop = vi.fn(async (item: { locusId: string }, rating: string) => ({
      before: { id: item.locusId },
      // Again leaves the card on a learning step.
      after: rating === "again" ? { id: item.locusId, step: 0, nextReviewAt: "2999-01-01T00:00:00.000Z" } : { id: item.locusId },
    }));
    const undoDueRating = vi.fn(async () => true);
    vi.mocked(usePalaceStore).mockImplementation((selector) => selector({ ...state, rateDueStop, undoDueRating } as unknown as PalaceStore));
    const due = (day: number) => `2026-02-0${day}T00:00:00.000Z`;
    const withNodes = (id: string, days: number[]) => {
      const snapshot = reviewed(id, days.map(due));
      return { ...snapshot, nodes: days.map((_, i) => ({ id: `${id}-node${i}`, objectId: `${id}-o${i}`, title: `Secret ${id} ${i}`, content: `<img src="secret-${id}-${i}.png">`, glyph: "🔦" })) } as unknown as DueQueueSnapshot;
    };
    // By date alone the flight would go p2, p3, p2.
    const snapshots = [withNodes("p2", [1, 3]), withNodes("p3", [2])];
    setReview(snapshots);
    const load = vi.spyOn(getPalaceRepository(), "loadPalace").mockImplementation(
      async (id) => {
        const nodes = snapshots.find(({ palace }) => palace.id === id)?.nodes;
        return (nodes
          ? {
              nodes,
              canvasObjects: nodes.map((n, i) => ({ id: n.objectId, x: i * 300, y: 0, width: 180, height: 100 })),
              edges: nodes[1] ? [{ id: "e", sourceNodeId: nodes[0]!.id, targetNodeId: nodes[1].id }] : [],
            }
          : null) as never;
      },
    );
    vi.stubGlobal("matchMedia", () => ({ matches: true })); // reduced motion: arrive at once
    try {
      const { container } = render(<AtlasEditorPage onOpenPalace={vi.fn()} />);
      fireEvent.click(await screen.findByRole("button", { name: "Fly my reviews (3)" }));
      const flight = screen.getByRole("region", { name: "Review flight" });
      expect(flight).toHaveTextContent("1 of 3 · p2");
      expect(screen.getAllByTestId("atlas-cover").map((cover) => cover.getAttribute("data-asked"))).toEqual(["true", null]);
      expect(container.innerHTML).not.toMatch(/secret|🔦/i); // its name, its picture and its glyph
      expect(container.querySelector("[data-atlas-link]")).toBeNull();
      fireEvent.keyDown(window, { key: "3" }); // no rating before the answer is seen
      expect(rateDueStop).not.toHaveBeenCalled();

      fireEvent.keyDown(window, { key: " " });
      expect(screen.getByTestId("flight-answer")).toHaveTextContent("Secret p2 0");
      expect(screen.getByRole("button", { name: "Choose node Secret p2 0" })).toBeInTheDocument();
      expect(container.querySelector("image")).toHaveAttribute("href", "secret-p2-0.png");
      expect(container.innerHTML).not.toMatch(/secret.p2.1/i);
      fireEvent.keyDown(window, { key: "1" });
      fireEvent.keyDown(window, { key: "1" }); // a double press rates once
      await waitFor(() => expect(flight).toHaveTextContent("2 of 4 · p2"));
      expect(rateDueStop).toHaveBeenCalledTimes(1);

      // Switching the view keeps the flight; undo goes back to the rated card.
      fireEvent.click(screen.getByRole("button", { name: "2D" }));
      expect(await screen.findByRole("region", { name: "Review flight" })).toHaveTextContent("2 of 4 · p2");
      fireEvent.keyDown(window, { key: "u" });
      await waitFor(() => expect(screen.getByRole("region", { name: "Review flight" })).toHaveTextContent("1 of 3 · p2"));
      fireEvent.keyDown(window, { key: "1" });
      for (const place of ["2 of 4 · p2", "3 of 4 · p3", "4 of 4 · p2"]) {
        await waitFor(() => expect(screen.getByRole("region", { name: "Review flight" })).toHaveTextContent(place));
        // The last is the missed card, asked again: its node is hidden again too.
        expect(screen.getByTestId("flight-answer")).not.toHaveTextContent("Secret");
        if (place.startsWith("4")) expect(container.innerHTML).not.toContain("Secret p2 0");
        fireEvent.keyDown(window, { key: " " });
        fireEvent.keyDown(window, { key: "3" });
      }
      await waitFor(() => expect(screen.getByRole("region", { name: "Review flight" })).toHaveTextContent("Done: 4 cards reviewed"));
      // The rating taken back does not count; the card asked again counts twice.
      expect(screen.getByTestId("flight-results")).toHaveTextContent("Again 1Hard 0Good 3Easy 0");
      expect(screen.getByRole("img", { name: "p2: 1 Again, 2 Good" })).toBeInTheDocument();
      expect(screen.getByRole("img", { name: "p3: 1 Good" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("region", { name: "Review flight" })).not.toBeInTheDocument();
    } finally {
      load.mockRestore();
      vi.stubGlobal("matchMedia", undefined);
    }
  });

  it("shows a palace's emoji on the map", async () => {
    Object.assign(state, { palaces: [{ id: "p1", name: "Cells", atlasPath: null, emoji: "🧬" }] });
    render(<AtlasEditorPage onOpenPalace={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Choose palace Cells" })).toHaveTextContent("🧬");
  });

  it("keeps a picture back while a box that lies on it is hidden", async () => {
    const snapshot = {
      ...reviewed("p1", ["2026-02-01T00:00:00.000Z"]),
      nodes: [
        { id: "p1-node0", objectId: "box", title: "Nucleus", content: "" },
        { id: "diagram", objectId: "diagram", title: "Cell diagram", content: '<img src="cell.png">' },
      ],
    } as unknown as DueQueueSnapshot;
    setReview([snapshot]);
    const load = vi.spyOn(getPalaceRepository(), "loadPalace").mockImplementation(
      async (id) =>
        (id === "p1"
          ? {
              nodes: snapshot.nodes,
              canvasObjects: [
                { id: "box", x: 250, y: 150, width: 180, height: 60 },
                { id: "diagram", x: 0, y: 0, width: 600, height: 400 },
              ],
              edges: [],
            }
          : null) as never,
    );
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    try {
      const { container } = render(<AtlasEditorPage onOpenPalace={vi.fn()} />);
      fireEvent.click(await screen.findByRole("button", { name: "Fly my reviews (1)" }));
      expect(screen.getByRole("button", { name: "Choose node Cell diagram" })).toBeInTheDocument();
      expect(container.querySelector("image")).toBeNull();
      fireEvent.keyDown(window, { key: " " });
      expect(container.querySelector("image")).toHaveAttribute("href", "cell.png");
    } finally {
      load.mockRestore();
      vi.stubGlobal("matchMedia", undefined);
    }
  });

  it("should render the page without errors", () => {
    render(<AtlasEditorPage onOpenPalace={vi.fn()} />);
    expect(screen.getByText("Atlas Hierarchy")).toBeInTheDocument();
  });
});
