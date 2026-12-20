import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildDueQueue, type GlobalDueItem } from "../domain/services/dueQueue";
import type { PalaceSnapshot } from "../domain/entities/types";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { INBOX_NAME, loadInboxNotes, splitCapture } from "./inbox";
import { captureToInbox } from "./inboxCapture";
import { LiteApp } from "./LiteApp";
import { LiteNotes } from "./LiteNotes";
import { LitePalaceView } from "./LitePalaceView";
import { cardFor } from "../components/recallCard";
import { LiteRecall } from "./LiteRecall";

// The picture needs a real canvas; the stop list under it is what is tested here.
vi.mock("../canvas/MemoryPalaceCanvas", () => ({ MemoryPalaceCanvas: () => null }));

describe("quick capture", () => {
  it("takes the first line as the title and escapes the rest", () => {
    expect(splitCapture("  Kitchen \n\nknife <sharp>\n& block ")).toEqual({
      title: "Kitchen",
      content: "<p>knife &lt;sharp&gt;</p><p>&amp; block</p>",
    });
  });

  it("files notes into one Inbox palace, newest first, without opening its canvas", async () => {
    await captureToInbox("First\nwith a note");
    await captureToInbox("Second");
    const inboxes = (await getPalaceRepository().listPalaces()).filter((p) => p.name === INBOX_NAME);
    expect(inboxes).toHaveLength(1);
    const notes = await loadInboxNotes();
    expect(notes.map((n) => [n.title, n.content])).toEqual([
      ["Second", ""],
      ["First", "<p>with a note</p>"],
    ]);
    // The canvas the desktop opens holds the same nodes.
    const snap = await getPalaceRepository().loadPalace(inboxes[0].id);
    expect(snap!.palace.editorSnapshot).toContain("with a note");
  });

  it("refuses an empty note", async () => {
    await expect(captureToInbox("   \n ")).rejects.toThrow("Write something first.");
  });
});

describe("quick add", () => {
  it("adds a card to the picked route as its next stop, and Recall asks its cue straight away", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Capitals");
    const snap = (await repo.loadPalace(palace.id))!;
    await repo.savePalace({ ...snap, routes: [{ id: "r-cap", palaceId: palace.id, name: "Europe" }] });

    render(<LiteNotes version={0} />);
    await screen.findByRole("option", { name: "Capitals › Europe" });
    fireEvent.change(screen.getByRole("combobox", { name: "Add to" }), { target: { value: "r-cap" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Cue" }), { target: { value: "Capital of Georgia" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Answer" }), { target: { value: "Tbilisi\non the Kura" } });
    fireEvent.click(screen.getByRole("button", { name: "Add stop" }));
    await screen.findByText("Added as stop 0 of Europe.");

    // The form is ready for the next card, and the same route is offered again next time.
    expect(screen.getByRole("textbox", { name: "Cue" })).toHaveValue("");
    expect(localStorage.getItem("mp.liteAddRoute")).toBe("r-cap");

    const saved = (await repo.loadPalace(palace.id))!;
    expect(saved.nodes.map((node) => [node.title, node.content])).toEqual([["Tbilisi", "<p>on the Kura</p>"]]);
    expect(saved.loci).toMatchObject([{ routeId: "r-cap", nodeId: saved.nodes[0]!.id, orderIndex: 0, label: "Capital of Georgia" }]);
    expect(saved.palace.editorSnapshot).toContain("Tbilisi");

    // Typed rather than encoded on the canvas, so it starts on the learning steps, due now.
    expect(saved.loci[0]!.step).toBe(0);
    const due = buildDueQueue([saved]).items;
    expect(cardFor(due[0]!, saved)).toMatchObject({ cue: "Capital of Georgia", answer: "Tbilisi — on the Kura" });
  });
});

const item = (over: Partial<GlobalDueItem> = {}): GlobalDueItem => ({
  palaceId: "p1",
  palaceName: "Palace",
  routeId: "r1",
  routeName: "Route",
  nodeId: "n1",
  locusId: "l1",
  locusLabel: "Door",
  nodeTitle: "Kettle",
  nextReviewAt: "2020-01-01T00:00:00.000Z",
  slot: null,
  dueCards: 1,
  stopNumber: 1,
  kind: "review",
  ...over,
});

const snapWith = (node: Partial<PalaceSnapshot["nodes"][number]>): PalaceSnapshot =>
  ({
    palace: { id: "p1", name: "Palace", createdAt: "" },
    canvasObjects: [],
    nodes: [{ id: "n1", objectId: "o1", title: "Kettle", content: "<p>boils <b>water</b></p>", ...node }],
    edges: [],
    routes: [],
    loci: [],
  }) as unknown as PalaceSnapshot;

describe("quick add route search", () => {
  it("narrows the route list to what is typed, and picks the one match", async () => {
    localStorage.clear(); // An earlier test leaves its route remembered.
    const repo = getPalaceRepository();
    for (const [name, routeNames] of [
      ["Bible search", ["Law", "Prophets"]],
      ["Capitals search", ["Balkans"]],
    ] as const) {
      const palace = await repo.createPalace(name);
      const snap = (await repo.loadPalace(palace.id))!;
      await repo.savePalace({
        ...snap,
        routes: routeNames.map((routeName, at) => ({ id: `rs-${name}-${at}`, palaceId: palace.id, name: routeName })),
      });
    }
    render(<LiteNotes version={0} />);
    const find = await screen.findByRole("searchbox", { name: "Find a route" });
    const picker = screen.getByRole("combobox", { name: "Add to" }) as HTMLSelectElement;
    const listed = () => [...picker.options].map((option) => option.textContent);

    fireEvent.change(find, { target: { value: "bible" } });
    expect(listed()).toEqual(["Inbox: a note to place later", "Bible search › Law", "Bible search › Prophets"]);
    expect(picker.value).toBe("");

    fireEvent.change(find, { target: { value: "proph" } });
    expect(picker.value).toBe("rs-Bible search-1");
    expect(screen.getByRole("textbox", { name: "Cue" })).toBeTruthy();

    // The picked route stays in the list when the search no longer matches it.
    fireEvent.change(find, { target: { value: "balkans" } });
    expect(picker.value).toBe("rs-Capitals search-0");
    fireEvent.change(find, { target: { value: "zzz" } });
    expect(listed()).toEqual(["Inbox: a note to place later", "Capitals search › Balkans"]);
  });
});

describe("recall cards", () => {
  it("asks for the stop by its place and answers with the node and its note", () => {
    expect(cardFor(item(), snapWith({}))).toMatchObject({ cue: "Door", answer: "Kettle — boils water" });
  });

  it("asks an NEDF card's own question", () => {
    const card = cardFor(item({ slot: "essence" }), snapWith({ nedf: { essence: "makes tea water hot" } }));
    expect(card).toMatchObject({ cue: "makes tea water hot", answer: "Kettle" });
  });
});

describe("recall on the phone", () => {
  // Earlier tests leave due cards behind; each of these counts its own.
  beforeEach(async () => {
    const repo = getPalaceRepository();
    for (const palace of await repo.listPalaces()) await repo.purgePalace(palace.id);
  });

  it("rates a due stop, saves its schedule, and counts the review", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Recall test");
    const snap = (await repo.loadPalace(palace.id))!;
    await repo.savePalace({
      ...snap,
      nodes: [{ id: "n9", objectId: "o9", title: "Lamp", content: "" } as PalaceSnapshot["nodes"][number]],
      routes: [{ id: "r9", palaceId: palace.id, name: "Hall", inReview: true }],
      loci: [{ id: "l9", routeId: "r9", nodeId: "n9", orderIndex: 0, label: "Shelf", nextReviewAt: "2020-01-01T00:00:00.000Z" }],
    });

    render(<LiteRecall version={0} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
    fireEvent.click(screen.getByRole("button", { name: /^Good/ }));
    await screen.findByText(/Nothing else is due/);

    const saved = (await repo.loadPalace(palace.id))!.loci[0];
    expect(Date.parse(saved.nextReviewAt!)).toBeGreaterThan(Date.now());
    const events = await repo.listAnalyticsEvents();
    expect(events.some((e) => e.eventType === "walk_recall_rated" && e.nodeId === "n9")).toBe(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy());
  });

  it("reviews one deck when it is picked, and every deck again when All is", async () => {
    const repo = getPalaceRepository();
    for (const [name, atlasPath, id] of [
      ["Law", "Bible/OT", "law"],
      ["Capitals", "Geography", "cap"],
    ] as const) {
      const palace = await repo.createPalace(name);
      const snap = (await repo.loadPalace(palace.id))!;
      await repo.savePalace({
        ...snap,
        palace: { ...snap.palace, atlasPath },
        nodes: [{ id: `n-${id}`, objectId: `o-${id}`, title: name, content: "" } as PalaceSnapshot["nodes"][number]],
        routes: [{ id: `r-${id}`, palaceId: palace.id, name: `${name} route`, inReview: true }],
        loci: [{ id: `l-${id}`, routeId: `r-${id}`, nodeId: `n-${id}`, orderIndex: 0, label: "Shelf", nextReviewAt: "2020-01-01T00:00:00.000Z" }],
      });
    }

    render(<LiteRecall version={0} />);
    await screen.findByText(/^1 of 2/);
    const deck = screen.getByRole("combobox", { name: "Deck" });
    expect([...deck.querySelectorAll("option")].map((option) => option.textContent?.trim())).toEqual([
      "All decks · 2",
      "Bible · 1",
      "OT · 1",
      "Geography · 1",
    ]);

    fireEvent.change(deck, { target: { value: "deck:Bible/OT" } });
    await screen.findByText(/^1 of 1 · Law/);
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    fireEvent.click(screen.getByRole("button", { name: /^Good/ }));
    await screen.findByText("Done: 1 reviewed. Nothing else is due in OT.");

    // Capitals was left alone, and is asked once every deck is picked again.
    fireEvent.change(screen.getByRole("combobox", { name: "Deck" }), { target: { value: "" } });
    await screen.findByText(/^1 of 1 · Capitals/);
  });

  it("asks a failed card again in the same session until it is passed", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Steps test");
    const snap = (await repo.loadPalace(palace.id))!;
    await repo.savePalace({
      ...snap,
      nodes: [{ id: "n7", objectId: "o7", title: "Lamp", content: "" } as PalaceSnapshot["nodes"][number]],
      routes: [{ id: "r7", palaceId: palace.id, name: "Hall", inReview: true }],
      loci: [{ id: "l7", routeId: "r7", nodeId: "n7", orderIndex: 0, label: "Shelf", repetitions: 3, interval: 15, nextReviewAt: "2020-01-01T00:00:00.000Z" }],
    });
    const stop = async () => (await repo.loadPalace(palace.id))!.loci[0]!;

    render(<LiteRecall version={0} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
    // Each button says when its rating brings the card back.
    expect(screen.getByRole("button", { name: /^Again/ })).toHaveTextContent("10m");
    expect(screen.getByRole("button", { name: /^Good/ })).toHaveTextContent("1mo");
    fireEvent.click(screen.getByRole("button", { name: /^Again/ }));

    // Failed: the same card is next, 2 of 2, on a learning step.
    await screen.findByText(/^2 of 2/);
    expect(await stop()).toMatchObject({ step: 1, lapses: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    fireEvent.click(screen.getByRole("button", { name: /^Good/ }));

    await screen.findByText(/Nothing else is due/);
    const passed = await stop();
    expect(passed).not.toHaveProperty("step");
    expect(Date.parse(passed.nextReviewAt!)).toBeGreaterThan(Date.now() + 23 * 3600_000);
  });

  it("checks a typed answer, leaves the rating to the learner, and starts the next card empty", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Typed test");
    const snap = (await repo.loadPalace(palace.id))!;
    const titles = ["Lamp", "Chair", "Rug"];
    await repo.savePalace({
      ...snap,
      nodes: titles.map((title) => ({ id: title, objectId: `o-${title}`, title, content: "" }) as PalaceSnapshot["nodes"][number]),
      routes: [{ id: "r4", palaceId: palace.id, name: "Hall", inReview: true }],
      loci: titles.map((title, at) => ({ id: `l-${title}`, routeId: "r4", nodeId: title, orderIndex: at, label: `Place ${at}`, repetitions: 2, interval: 6, nextReviewAt: `2020-01-0${at + 1}T00:00:00.000Z` })),
    });
    const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: /Type the answer/ });
    const answer = (text: string) => {
      fireEvent.change(field(), { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    };

    render(<LiteRecall version={0} />);
    await screen.findByText(/^1 of 3/);
    expect(field()).not.toHaveFocus();
    answer("lmp");
    expect(screen.getByTestId("typed-answer-diff")).toHaveTextContent("You typed lmp → Lamp");
    expect((await repo.loadPalace(palace.id))!.loci[0]!.repetitions).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: /^Hard/ }));

    // Answers are being typed, so the next field takes the cursor. A skipped card's text goes with it.
    await screen.findByText(/^2 of 3/);
    expect(field()).toHaveFocus();
    fireEvent.change(field(), { target: { value: "Cha" } });
    fireEvent.click(screen.getByRole("button", { name: "Skip today" }));
    await screen.findByText(/^2 of 2/);
    expect(field().value).toBe("");
    answer(" rug ");
    expect(screen.getByText("✓ Correct")).toBeTruthy();
  });

  it("asks with 4 answers to pick from once choices are on, and says which was picked", async () => {
    localStorage.removeItem("mp-multiple-choice");
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Choice test");
    const snap = (await repo.loadPalace(palace.id))!;
    const titles = ["Lamp", "Chair", "Rug", "Desk", "Bed"];
    await repo.savePalace({
      ...snap,
      nodes: titles.map((title) => ({ id: title, objectId: `o-${title}`, title, content: "" }) as PalaceSnapshot["nodes"][number]),
      routes: [{ id: "r-mc", palaceId: palace.id, name: "Hall", inReview: true }],
      loci: titles.map((title, at) => ({ id: `l-${title}`, routeId: "r-mc", nodeId: title, orderIndex: at, label: `Place ${at}`, nextReviewAt: at < 2 ? `2020-01-0${at + 1}T00:00:00.000Z` : "2999-01-01T00:00:00.000Z" })),
    });
    const options = () => screen.queryAllByRole("button", { name: /^\d: / });

    render(<LiteRecall version={0} />);
    await screen.findByText(/^1 of 2/);
    expect(options()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Choices off" }));
    expect(options()).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Show answer" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^\d: Lamp$/ }));
    screen.getByText("✓ Right choice");
    // The learner still rates it.
    fireEvent.click(screen.getByRole("button", { name: /^Good/ }));

    await screen.findByText(/^2 of 2/);
    fireEvent.click(options().find((button) => !button.textContent!.includes("Chair"))!);
    screen.getByText(/✗ You chose/);
    expect(localStorage.getItem("mp-multiple-choice")).toBe("on");
    localStorage.removeItem("mp-multiple-choice");
  });

  it("skips a card until tomorrow or suspends it, without rating it", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Hold test");
    const snap = (await repo.loadPalace(palace.id))!;
    const node = (id: string, title: string) => ({ id, objectId: `o-${id}`, title, content: "" }) as PalaceSnapshot["nodes"][number];
    const stop = (id: string, nodeId: string, orderIndex: number, lapses?: number) => ({
      id, routeId: "r5", nodeId, orderIndex, label: `Place ${orderIndex}`, repetitions: 2, interval: 6,
      nextReviewAt: `2020-01-0${orderIndex + 1}T00:00:00.000Z`, ...(lapses ? { lapses } : {}),
    });
    await repo.savePalace({
      ...snap,
      nodes: [node("a", "Lamp"), node("b", "Chair"), node("c", "Rug")],
      routes: [{ id: "r5", palaceId: palace.id, name: "Hall", inReview: true }],
      loci: [stop("la", "a", 0), stop("lb", "b", 1, 8), stop("lc", "c", 2)],
    });
    const saved = async (id: string) => (await repo.loadPalace(palace.id))!.loci.find((locus) => locus.id === id)!;

    render(<LiteRecall version={0} />);
    await screen.findByText(/^1 of 3/);
    fireEvent.click(screen.getByRole("button", { name: "Skip today" }));
    await screen.findByText(/^1 of 2/);
    expect(Date.parse((await saved("la")).buriedUntil!)).toBeGreaterThan(Date.now());
    expect((await saved("la")).repetitions).toBe(2);

    // The second card has been failed eight times: it says so, and can be parked.
    expect(screen.getByText(/Leech: failed 8 times/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Suspend" }));
    await screen.findByText(/^1 of 1/);
    expect(await saved("lb")).toMatchObject({ suspended: true });
    expect(screen.queryByText(/Leech/)).toBeNull();
  });

  it("deletes an Inbox note dragged to the left, after the time to undo it", async () => {
    await captureToInbox("Milk");
    await captureToInbox("Eggs");
    const view = render(<LiteNotes version={0} />);
    const row = (await screen.findByText("Eggs")).closest("div")!;
    // A short drag springs back; one past half the row deletes.
    fireEvent.pointerDown(row, { clientX: 300, clientY: 10 });
    fireEvent.pointerMove(row, { clientX: 290, clientY: 10 });
    fireEvent.pointerUp(row);
    expect(screen.queryByText(/Deleted/)).toBeNull();
    fireEvent.pointerDown(row, { clientX: 300, clientY: 10 });
    fireEvent.pointerMove(row, { clientX: 100, clientY: 12 });
    fireEvent.pointerUp(row);
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(screen.getByText("Eggs")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete Eggs" }));
    expect(screen.getByText("Deleted Eggs")).toBeTruthy();
    // Leaving the tab before the time is up still deletes it.
    view.unmount();
    await waitFor(async () => expect((await loadInboxNotes()).map((note) => note.title)).toEqual(["Milk"]));
  });

  it("folds palaces into their atlas groups, closed until a group is tapped", async () => {
    const repo = getPalaceRepository();
    await repo.createPalace("Loose");
    const law = await repo.createPalace("Law");
    const psalms = await repo.createPalace("Psalms");
    for (const [palace, atlasPath] of [
      [law, "Bible/OT"],
      [psalms, "Bible"],
    ] as const) {
      const snap = (await repo.loadPalace(palace.id))!;
      await repo.savePalace({ ...snap, palace: { ...snap.palace, atlasPath } });
    }
    const view = render(<LiteApp />);
    await screen.findByRole("button", { name: "Delete Loose" });
    expect(screen.queryByText("Psalms")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Bible/ }));
    await screen.findByText("Psalms");
    expect(screen.queryByText("Law")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^OT/ }));
    await screen.findByText("Law");

    fireEvent.click(screen.getByRole("button", { name: /^Bible/ }));
    expect(screen.queryByText("Psalms")).toBeNull();
    expect(screen.queryByText("Law")).toBeNull();
    view.unmount();
  });

  it("opens Recall on a folder's deck from Palaces, and on every deck from the Recall tab", async () => {
    const repo = getPalaceRepository();
    for (const [name, atlasPath, id] of [
      ["Law", "Bible/OT", "law"],
      ["Capitals", "Geography", "cap"],
    ] as const) {
      const palace = await repo.createPalace(name);
      const snap = (await repo.loadPalace(palace.id))!;
      await repo.savePalace({
        ...snap,
        palace: { ...snap.palace, atlasPath },
        nodes: [{ id: `n-${id}`, objectId: `o-${id}`, title: name, content: "" } as PalaceSnapshot["nodes"][number]],
        routes: [{ id: `r-${id}`, palaceId: palace.id, name: `${name} route`, inReview: true }],
        loci: [{ id: `l-${id}`, routeId: `r-${id}`, nodeId: `n-${id}`, orderIndex: 0, label: "Shelf", nextReviewAt: "2020-01-01T00:00:00.000Z" }],
      });
    }
    const view = render(<LiteApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Recall Bible" }));
    await screen.findByText(/^1 of 1 · Law/);
    expect((screen.getByRole("combobox", { name: "Deck" }) as HTMLSelectElement).value).toBe("deck:Bible");

    fireEvent.click(screen.getByRole("button", { name: "Palaces" }));
    fireEvent.click(await screen.findByRole("button", { name: "Recall" }));
    await screen.findByText(/^1 of 2/);
    view.unmount();
  });

  it("puts a palace dragged to the left into the Trash", async () => {
    const repo = getPalaceRepository();
    await repo.createPalace("Old deck");
    const view = render(<LiteApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Old deck" }));
    view.unmount();
    await waitFor(async () => expect((await repo.listTrashedPalaces()).map((palace) => palace.name)).toContain("Old deck"));
    expect((await repo.listPalaces()).map((palace) => palace.name)).not.toContain("Old deck");
  });

  it("suspends a whole route or palace from the palace view, and resumes it", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Deck test");
    const snap = (await repo.loadPalace(palace.id))!;
    const node = (id: string) => ({ id, objectId: `o-${id}`, title: id, content: "" }) as PalaceSnapshot["nodes"][number];
    const stop = (id: string, routeId: string, buriedUntil?: string) => ({
      id, routeId, nodeId: id, orderIndex: 0, label: id, nextReviewAt: "2020-01-01T00:00:00.000Z", ...(buriedUntil ? { buriedUntil } : {}),
    });
    await repo.savePalace({
      ...snap,
      nodes: [node("a"), node("b")],
      routes: [
        { id: "flags", palaceId: palace.id, name: "Flags", inReview: true },
        { id: "words", palaceId: palace.id, name: "Words", inReview: true },
      ],
      loci: [stop("a", "flags"), stop("b", "words", "2999-01-01T00:00:00.000Z")],
    });
    const saved = async () => (await repo.loadPalace(palace.id))!.loci.map((locus) => [locus.id, !!locus.suspended]);

    render(<LitePalaceView palaceId={palace.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Suspend route Flags" }));
    await waitFor(async () => expect(await saved()).toEqual([["a", true], ["b", false]]));
    expect(screen.getByRole("button", { name: "Resume route Flags" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Suspend the whole palace" }));
    await waitFor(async () => expect(await saved()).toEqual([["a", true], ["b", true]]));
    fireEvent.click(screen.getByRole("button", { name: "Resume the whole palace" }));
    await waitFor(async () => expect(await saved()).toEqual([["a", false], ["b", false]]));
    // Skipped for today before, still skipped.
    expect((await repo.loadPalace(palace.id))!.loci[1]!.buriedUntil).toBe("2999-01-01T00:00:00.000Z");
  });

  it("stops at the day's limit of new cards, and goes past it when asked", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Limit test");
    const snap = (await repo.loadPalace(palace.id))!;
    const ids = ["a", "b", "c"];
    await repo.savePalace({
      ...snap,
      nodes: ids.map((id) => ({ id, objectId: `o-${id}`, title: `Node ${id}`, content: "" }) as PalaceSnapshot["nodes"][number]),
      routes: [{ id: "r6", palaceId: palace.id, name: "Hall", inReview: true }],
      loci: ids.map((id, at) => ({ id: `l-${id}`, routeId: "r6", nodeId: id, orderIndex: at, label: `Place ${at}`, nextReviewAt: `2020-01-0${at + 1}T00:00:00.000Z` })),
    });
    localStorage.setItem("mp-review-limits", JSON.stringify({ newPerDay: 1, reviewsPerDay: 200 }));
    try {
      render(<LiteRecall version={0} />);
      await screen.findByText(/^1 of 1/);
      fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
      fireEvent.click(screen.getByRole("button", { name: /^Easy/ }));
      await screen.findByText("2 new stops left for another day: today's limit is reached.");

      fireEvent.click(screen.getByRole("button", { name: "Review them anyway" }));
      await screen.findByText(/^1 of 2/);
    } finally {
      localStorage.removeItem("mp-review-limits");
    }
  });

  it("asks a cloze card with its blank open, and moves only that blank's schedule", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Cloze test");
    const snap = (await repo.loadPalace(palace.id))!;
    const title = "{{c1::Tbilisi}} is the capital of {{c2::Georgia}}";
    await repo.savePalace({
      ...snap,
      nodes: [{ id: "n-cloze", objectId: "o-cloze", title, content: "" } as PalaceSnapshot["nodes"][number]],
      routes: [{ id: "r-cloze", palaceId: palace.id, name: "Cities", inReview: true }],
      loci: [{ id: "l-cloze", routeId: "r-cloze", nodeId: "n-cloze", orderIndex: 0, label: "", nextReviewAt: "2020-01-01T00:00:00.000Z" }],
    });

    render(<LiteRecall version={0} />);
    await screen.findByText("[…] is the capital of Georgia");
    fireEvent.change(screen.getByLabelText(/Type the answer/), { target: { value: "tbilisi" } });
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    screen.getByText(/Correct/);
    screen.getByText("Tbilisi — Tbilisi is the capital of Georgia");
    fireEvent.click(screen.getByRole("button", { name: /^Easy/ }));
    await waitFor(async () =>
      expect(Object.keys((await repo.loadPalace(palace.id))!.loci[0]!.slotSchedules ?? {})).toEqual(["cloze1"]),
    );
  });

  it("shows the picture asked with the cue before the answer, and only after it when asked the other way round", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Cue picture test");
    const snap = (await repo.loadPalace(palace.id))!;
    const cueMedia = '<p><img src="data:image/png;base64,AA"></p>';
    const stop = { routeId: "r-flag", label: "Whose flag?", cueMedia };
    await repo.savePalace({
      ...snap,
      nodes: [
        { id: "n-ge", objectId: "o-ge", title: "Georgia", content: "" } as PalaceSnapshot["nodes"][number],
        { id: "n-fr", objectId: "o-fr", title: "France", content: "" } as PalaceSnapshot["nodes"][number],
      ],
      routes: [{ id: "r-flag", palaceId: palace.id, name: "Flags", inReview: true }],
      loci: [
        { ...stop, id: "l-ge", nodeId: "n-ge", orderIndex: 0, nextReviewAt: "2020-01-01T00:00:00.000Z" },
        // Only its reverse card is due: one card of a stop is asked a day.
        { ...stop, id: "l-fr", nodeId: "n-fr", orderIndex: 1, nextReviewAt: "2999-01-01T00:00:00.000Z", bothWays: true },
      ],
    });

    render(<LiteRecall version={0} />);
    await screen.findByText(/^1 of 2/);
    const cue = () => screen.queryByRole("img", { name: "Asked with the cue" });
    const asksForward = !!screen.queryByText("Whose flag?");
    // Asked forward, the picture is part of the question; asked the other way, of the answer.
    expect(!!cue()).toBe(asksForward);
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    expect(cue()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Good/ }));

    await screen.findByText(/^2 of 2/);
    expect(!!screen.queryByText("Whose flag?")).toBe(!asksForward);
    expect(!!cue()).toBe(!asksForward);
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    expect(cue()).toBeTruthy();
  });

  it("asks a stop the other way round, without showing the cue it asks for", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Reverse test");
    const snap = (await repo.loadPalace(palace.id))!;
    await repo.savePalace({
      ...snap,
      nodes: [{ id: "n-rev", objectId: "o-rev", title: "Tbilisi", content: "" } as PalaceSnapshot["nodes"][number]],
      routes: [{ id: "r-rev", palaceId: palace.id, name: "Cities", inReview: true }],
      loci: [{ id: "l-rev", routeId: "r-rev", nodeId: "n-rev", orderIndex: 0, label: "Capital of Georgia", nextReviewAt: "2999-01-01T00:00:00.000Z", bothWays: true }],
    });

    render(<LiteRecall version={0} />);
    await screen.findByText("Tbilisi");
    expect(screen.queryByText(/Capital of Georgia/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Type the answer/), { target: { value: "capital of georgia" } });
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    screen.getByText(/Correct/);
    fireEvent.click(screen.getByRole("button", { name: /^Easy/ }));
    await waitFor(async () =>
      expect((await repo.loadPalace(palace.id))!.loci[0]).toMatchObject({
        nextReviewAt: "2999-01-01T00:00:00.000Z",
        slotSchedules: { reverse: { repetitions: 1 } },
      }),
    );
  });

  it("plays a note's sound once the answer is shown, not before", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Sound test");
    const snap = (await repo.loadPalace(palace.id))!;
    const src = "data:audio/mpeg;base64,AAAA";
    await repo.savePalace({
      ...snap,
      nodes: [{ id: "n-snd", objectId: "o-snd", title: "gamarjoba", content: `<p><audio controls src="${src}"></audio></p>` } as PalaceSnapshot["nodes"][number]],
      routes: [{ id: "r-snd", palaceId: palace.id, name: "Words", inReview: true }],
      loci: [{ id: "l-snd", routeId: "r-snd", nodeId: "n-snd", orderIndex: 0, label: "Hello", nextReviewAt: "2000-01-01T00:00:00.000Z" }],
    });

    render(<LiteRecall version={0} />);
    const show = await screen.findByRole("button", { name: "Show answer" });
    expect(screen.queryByLabelText("Sound in the note")).toBeNull();
    fireEvent.click(show);
    expect(screen.getByLabelText("Sound in the note")).toHaveAttribute("src", src);
  });

  it("shows the picture a card asks a part of, with that part covered until it is revealed", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Picture test");
    const snap = (await repo.loadPalace(palace.id))!;
    const box = (id: string, type: string, x: number, w: number, props: object = {}) => ({
      id: `shape:${id}`, typeName: "shape", type, parentId: "page:p", x, y: 0, rotation: 0, props: { w, h: w, ...props }, meta: { mpNodeId: id },
    });
    const records = [
      { id: "asset:a", typeName: "asset", type: "image", props: { src: "data:image/png;base64,AA==" } },
      box("pic", "image", 0, 100, { assetId: "asset:a" }),
      box("aorta", "geo", 10, 10),
      box("vein", "geo", 50, 10),
      box("note", "geo", 80, 10),
    ];
    const node = (id: string, title: string) => ({ id, objectId: `o-${id}`, title, content: "" }) as PalaceSnapshot["nodes"][number];
    const stop = { routeId: "r-pic", label: "" };
    await repo.savePalace({
      ...snap,
      palace: { ...snap.palace, editorSnapshot: JSON.stringify({ document: { store: Object.fromEntries(records.map((r) => [r.id, r])) } }) },
      nodes: [node("pic", "Heart"), node("aorta", "Aorta"), node("vein", "Vena cava"), node("note", "Not on the route")],
      routes: [{ id: "r-pic", palaceId: palace.id, name: "Heart", inReview: true }],
      loci: [
        { ...stop, id: "l-a", nodeId: "aorta", orderIndex: 0, nextReviewAt: "2020-01-01T00:00:00.000Z" },
        { ...stop, id: "l-v", nodeId: "vein", orderIndex: 1, nextReviewAt: "2999-01-01T00:00:00.000Z" },
      ],
    });

    render(<LiteRecall version={0} />);
    await screen.findByTestId("occluded-picture");
    const covered = () => screen.getAllByTestId("picture-part").map((part) => [part.dataset.asked, part.dataset.covered]);
    // The box off the route is left alone.
    expect(covered()).toEqual([["true", "true"], [undefined, "true"]]);
    fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
    expect(covered()).toEqual([["true", undefined], [undefined, "true"]]);
    screen.getByText("Aorta");
    fireEvent.click(screen.getByRole("button", { name: /^Easy/ }));
    await waitFor(() => expect(screen.queryByTestId("occluded-picture")).toBeNull());
  });

  it("schedules with FSRS once it is on for this phone, and shows its gaps on the buttons", async () => {
    localStorage.setItem("mp-fsrs", "on");
    try {
      const repo = getPalaceRepository();
      const palace = await repo.createPalace("FSRS test");
      const snap = (await repo.loadPalace(palace.id))!;
      const last = new Date(Date.now() - 30 * 86_400_000 - 60_000).toISOString();
      await repo.savePalace({
        ...snap,
        nodes: [{ id: "n-fsrs", objectId: "o-fsrs", title: "Tbilisi", content: "" } as PalaceSnapshot["nodes"][number]],
        routes: [{ id: "r-fsrs", palaceId: palace.id, name: "Cities", inReview: true }],
        loci: [{ id: "l-fsrs", routeId: "r-fsrs", nodeId: "n-fsrs", orderIndex: 0, label: "Capital", interval: 30, easeFactor: 2.3, repetitions: 7, lastReviewedAt: last, nextReviewAt: "2020-01-01T00:00:00.000Z" }],
      });

      render(<LiteRecall version={0} />);
      fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
      fireEvent.click(screen.getByRole("button", { name: "Hard, back in 2mo" }));
      await waitFor(async () =>
        expect((await repo.loadPalace(palace.id))!.loci[0]).toMatchObject({ interval: 53, stability: 53.4546 }),
      );
    } finally {
      localStorage.removeItem("mp-fsrs");
    }
  });

  it("takes back a mis-tapped rating: the schedule is restored and the card is asked again", async () => {
    const repo = getPalaceRepository();
    const palace = await repo.createPalace("Undo test");
    const snap = (await repo.loadPalace(palace.id))!;
    const before = { id: "l8", routeId: "r8", nodeId: "n8", orderIndex: 0, label: "Shelf", repetitions: 3, interval: 15, easeFactor: 2.5, nextReviewAt: "2020-01-01T00:00:00.000Z" };
    await repo.savePalace({
      ...snap,
      nodes: [{ id: "n8", objectId: "o8", title: "Lamp", content: "" } as PalaceSnapshot["nodes"][number]],
      routes: [{ id: "r8", palaceId: palace.id, name: "Hall", inReview: true }],
      loci: [before],
    });
    const stop = async () => (await repo.loadPalace(palace.id))!.loci[0]!;

    render(<LiteRecall version={0} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
    expect(screen.queryByRole("button", { name: "Undo last rating" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Again/ }));
    await screen.findByText(/^2 of 2/);

    fireEvent.click(screen.getByRole("button", { name: "Undo last rating" }));
    // Back on the one card, unrevealed, with the copy queued for its learning step gone.
    await screen.findByText(/^1 of 1/);
    expect(screen.getByRole("button", { name: "Show answer" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo last rating" })).toBeNull();
    const restored = await stop();
    expect(restored).toMatchObject(before);
    expect(restored.step).toBeUndefined();
    expect(restored.lapses).toBeUndefined();
    const events = (await repo.listAnalyticsEvents()).filter((event) => event.nodeId === "n8").map((event) => event.eventType);
    expect(events.sort()).toEqual(["walk_rating_undone", "walk_recall_rated"]);
  });
});
