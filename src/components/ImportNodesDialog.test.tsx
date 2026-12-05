import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { AnkiDeck } from "../domain/services/ankiImport";
import { usePalaceStore } from "../store/palaceStore";
import { ImportNodesDialog } from "./ImportNodesDialog";

const readAnkiDeck = vi.fn<(file: File) => Promise<AnkiDeck>>();
vi.mock("../infrastructure/ankiDeck", () => ({ readAnkiDeck: (file: File) => readAnkiDeck(file) }));

describe("an Anki deck file", () => {
  const file = new File(["zip"], "World.apkg");
  const upload = () => document.querySelector<HTMLInputElement>("#import-csv-file")!;

  it("is imported 500 cards at a time, all to the same new route", async () => {
    const known = { ord: 0, type: 2, queue: 2, due: 10, ivl: 9, factor: 2500, reps: 4, lapses: 0, data: "" };
    readAnkiDeck.mockResolvedValue({ createdAt: 1_796_428_800, notes: Array.from({ length: 501 }, (_, i) => ({ fields: [`Cue ${i}`, `Answer ${i}`], cards: [known] })) });
    const importCards = vi.fn((route: string | null) => {
      if (!route) usePalaceStore.setState({ routes: [{ id: "new", palaceId: "p", name: "Imported cards" }], walkRouteId: "new" });
      return true;
    });
    usePalaceStore.setState({
      editorRef: {} as never,
      currentPalace: { id: "p", name: "P" } as never,
      routes: [],
      importCards,
      saveCurrent: vi.fn().mockResolvedValue(undefined),
    });
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    render(<ImportNodesDialog open onOpenChange={onOpenChange} />);

    await user.upload(upload(), file);
    expect(await screen.findByText("Preview (500)")).toBeInTheDocument();
    expect(screen.getByLabelText("Source")).toHaveValue("World.apkg\n\n501 to import, 501 with their schedule from Anki.");
    await user.click(screen.getByRole("button", { name: "Import selected" }));
    expect(await screen.findByText("Preview (1)")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Import selected" }));
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

    expect(importCards.mock.calls.map(([route, ...rest]) => [route, (rest as unknown as [unknown[]])[0].length])).toEqual([
      [null, 500],
      ["new", 1],
    ]);
  }, 30_000);

  it("says why it could not be read, and can be removed", async () => {
    readAnkiDeck.mockRejectedValue("This is not an Anki deck (.apkg or .colpkg).");
    const user = userEvent.setup();
    render(<ImportNodesDialog open onOpenChange={vi.fn()} />);
    await user.upload(upload(), file);
    expect(await screen.findByText(/not an Anki deck/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove file" }));
    expect(screen.queryByText(/not an Anki deck/)).toBeNull();
  });
});

describe("ImportNodesDialog DSL tab", () => {
  it("previews DSL nodes parsed from input", async () => {
    const user = userEvent.setup();
    render(<ImportNodesDialog open onOpenChange={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /^DSL$/ }));

    const textarea = screen.getByLabelText(/source/i);
    await user.click(textarea);
    await user.paste("@Demo\n\nAlpha\n: a body\n\nBeta\n: b body\n");

    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });

  it("surfaces a DSL parse error", async () => {
    const user = userEvent.setup();
    render(<ImportNodesDialog open onOpenChange={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /^DSL$/ }));
    const textarea = screen.getByLabelText(/source/i);
    await user.click(textarea);
    await user.paste("no header\n");

    expect(await screen.findByText(/missing-palace-header/)).toBeInTheDocument();
  });
});
