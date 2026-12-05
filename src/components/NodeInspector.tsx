import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { requestNavigation } from "../app/navigationEvents";
import { toRichText } from "@tldraw/tlschema";
import type { TLImageShape, TLShapeId } from "@tldraw/tlschema";
import { applyPortalRefToMeta, nodeKindFromMeta, nodeKindProps, portalDescriptor, portalRefFromMeta } from "../canvas/palacePortal";
import { plainTextFromRichText, resolveMemoryNodeTitle } from "../canvas/readShapeText";
import type { MemoryPalaceMeta } from "../canvas/memoryMeta";
import { promoteImageShapeToNode } from "../canvas/createMemoryShapes";
import { isMemoryNodeShape, isNodeCapableShape } from "../canvas/memoryNodeShape";
import type { MemoryEdge, MemoryNode, MemoryNodeKind, MemoryRoute, PalacePortalRef } from "../domain/entities/types";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { usePalaceStore } from "../store/palaceStore";
import { useWalkCardCover, useWalkHiddenNodeIds } from "./hooks/useWalkHiddenNodeIds";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NodeRouteMemberships } from "./NodeRouteMemberships";
import { AttributesEditor } from "./AttributesEditor";
import { ConceptGlyphField } from "./ConceptGlyphField";
import { NedfSlotsEditor } from "./NedfSlotsEditor";
import { EncodeSpeedBadge } from "./analytics/EncodeSpeedBadge";
import { CountShapeControls } from "./CountShapeControls";
import { TimelineEventFields } from "./TimelinePanel";
import { nodeEncodeSpeeds } from "../domain/services/encodeSpeed";
import { picturePart } from "../domain/services/picturePart";
import { cardNodeOf, normalizeNedf, stopNextReviewAt } from "../domain/services/nedf";

const AI_KEY_STORAGE = "mp-ai-anthropic-key";

import { MAX_SOUND_BYTES, noteSounds, withoutSounds, withSound } from "../domain/services/noteSounds";
import { sanitizeContentHtml } from "./sanitizeContentHtml";

function stripHtmlToText(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export { sanitizeContentHtml };

function normalizeEditorHtml(value: string) {
  const trimmed = sanitizeContentHtml(value).trim();
  return trimmed ? trimmed : "<p></p>";
}

/**
 * Open a link from node content outside the webview: external notes
 * (obsidian://), websites, etc. Inside Tauri the webview blocks navigation,
 * so this must go through the opener plugin (scoped in capabilities).
 */
async function openExternalUrl(url: string) {
  const hasTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  if (hasTauri) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

const palaceRepo = getPalaceRepository();

function resolveNodeSummary(
  editorRef: ReturnType<typeof usePalaceStore.getState>["editorRef"],
  nodeId: string | undefined,
  snapshotNodes: MemoryNode[],
) {
  if (!nodeId) return { title: "Unknown node", alias: "", id: "Unknown id" };
  if (editorRef) {
    for (const shapeId of editorRef.getCurrentPageShapeIds()) {
      const shape = editorRef.getShape(shapeId as TLShapeId);
      if (!isMemoryNodeShape(shape)) continue;
      const meta = shape.meta as MemoryPalaceMeta;
      if (meta.mpNodeId !== nodeId) continue;
      return {
        title: resolveMemoryNodeTitle(shape),
        alias: meta.mpAlias ?? "",
        id: nodeId,
      };
    }
  }
  const storedNode = snapshotNodes.find((node) => node.id === nodeId);
  if (storedNode) {
    return {
      title: storedNode.title || "Untitled",
      alias: storedNode.alias ?? "",
      id: nodeId,
    };
  }
  return { title: nodeId.slice(0, 8), alias: "", id: nodeId };
}

function resolveArrowBindingNodeIds(
  editorRef: ReturnType<typeof usePalaceStore.getState>["editorRef"],
  shapeId: TLShapeId,
) {
  const resolved = { sourceNodeId: undefined as string | undefined, targetNodeId: undefined as string | undefined };
  if (!editorRef) return resolved;

  const bindings = editorRef.getBindingsFromShape(shapeId, "arrow");
  for (const binding of bindings) {
    const terminal = (binding as { props?: { terminal?: string } }).props?.terminal;
    const targetShape = editorRef.getShape((binding as { toId: TLShapeId }).toId);
    const targetMeta = (targetShape?.meta ?? {}) as MemoryPalaceMeta;
    if (!targetMeta.mpNodeId) continue;
    if (terminal === "start") resolved.sourceNodeId = targetMeta.mpNodeId;
    if (terminal === "end") resolved.targetNodeId = targetMeta.mpNodeId;
  }

  return resolved;
}

function resolveEdgeMeta(
  editorRef: ReturnType<typeof usePalaceStore.getState>["editorRef"],
  shapeId: TLShapeId,
  meta: MemoryPalaceMeta,
  snapshotEdges: MemoryEdge[],
) {
  const bindingNodeIds = resolveArrowBindingNodeIds(editorRef, shapeId);
  const sourceNodeId = meta.mpSourceNodeId ?? bindingNodeIds.sourceNodeId;
  const targetNodeId = meta.mpTargetNodeId ?? bindingNodeIds.targetNodeId;

  const storedEdge =
    snapshotEdges.find((edge) => {
      if (meta.mpEdgeId && edge.id === meta.mpEdgeId) return true;
      if (meta.mpObjectId && edge.objectId === meta.mpObjectId) return true;
      if (sourceNodeId && targetNodeId) {
        return edge.sourceNodeId === sourceNodeId && edge.targetNodeId === targetNodeId;
      }
      return false;
    }) ?? null;

  return {
    edgeId: meta.mpEdgeId ?? storedEdge?.id,
    sourceNodeId: sourceNodeId ?? storedEdge?.sourceNodeId,
    targetNodeId: targetNodeId ?? storedEdge?.targetNodeId,
    castAb: meta.castAb ?? storedEdge?.castAb ?? "",
    castCd: meta.castCd ?? storedEdge?.castCd ?? "",
    castEf: meta.castEf ?? storedEdge?.castEf ?? "",
    castGh: meta.castGh ?? storedEdge?.castGh ?? "",
    alias: meta.mpAlias ?? storedEdge?.alias ?? "",
    hasGraphContext: !!(meta.mpEdgeId || storedEdge || sourceNodeId || targetNodeId),
  };
}

function resolvePortalDraft(meta: MemoryPalaceMeta, snapshotNodes: MemoryNode[]) {
  const storedNode = snapshotNodes.find((node) => node.id === meta.mpNodeId);
  return {
    kind: meta.mpNodeKind === "portal" ? "portal" : storedNode?.kind === "portal" ? "portal" : ("memory" as MemoryNodeKind),
    portal: portalRefFromMeta(meta) ?? storedNode?.portal ?? null,
  };
}

const STORE_ROLE_HINTS: Record<NonNullable<MemoryPalaceMeta["mpStoreRole"]>, string> = {
  cell: "A cell: rename it and fill it freely, it keeps this address.",
  sticker: "A sticker: rename it to your own image. Its five parts are the cells below it.",
  theme: "The block's theme image.",
  number: "Your image for this number. Edit the number from the store panel to change its cells.",
  image: "An image the number brings to mind. Its three parts are the cells below it.",
  event: "An event on the timeline. Change its date to move it.",
  "date-image": "Your image for this date: rename it. It moves with its event and is renamed with it while it is still a placeholder.",
};

function ReadOnlyMetaField({ id, label, value, subvalue }: { id: string; label: string; value: string; subvalue?: string }) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div id={id} className="mt-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-2 text-sm text-zinc-100">
        {value}
      </div>
      {subvalue ? <div className="mt-1 break-all text-[11px] text-zinc-500">{subvalue}</div> : null}
    </div>
  );
}

export function NodeInspector() {
  const palaces = usePalaceStore((s) => s.palaces);
  const currentPalace = usePalaceStore((s) => s.currentPalace);
  const routes = usePalaceStore((s) => s.routes);
  const loci = usePalaceStore((s) => s.loci);
  const editorRef = usePalaceStore((s) => s.editorRef);
  const selectedShapeId = usePalaceStore((s) => s.selectedShapeId);
  const walkHidden = useWalkHiddenNodeIds();
  const labelHiddenNodeId = useWalkCardCover().labelHiddenNodeId;
  const snapshotNodes = usePalaceStore((s) => s.nodes);
  const snapshotEdges = usePalaceStore((s) => s.edges);
  const analyticsEvents = usePalaceStore((s) => s.analyticsEvents);
  const encodeSpeeds = useMemo(() => nodeEncodeSpeeds(analyticsEvents, new Date().toISOString()), [analyticsEvents]);
  const loadPalaces = usePalaceStore((s) => s.loadPalaces);
  const openPalace = usePalaceStore((s) => s.openPalace);
  const [title, setTitle] = useState("");
  const [alias, setAlias] = useState("");
  const [content, setContent] = useState("");
  const [edgeLabel, setEdgeLabel] = useState("");
  const [edgeAlias, setEdgeAlias] = useState("");
  const [nodeKind, setNodeKind] = useState<MemoryNodeKind>("memory");
  const [portalPalaceId, setPortalPalaceId] = useState("");
  const [portalRouteId, setPortalRouteId] = useState("");
  const [portalRoutes, setPortalRoutes] = useState<MemoryRoute[]>([]);
  const [loadingPortalRoutes, setLoadingPortalRoutes] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [showSavedIndicator, setShowSavedIndicator] = useState(false);
  const savedIndicatorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentEditorRef = useRef<HTMLDivElement | null>(null);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [formatBarVisible, setFormatBarVisible] = useState(false);
  const soundInputRef = useRef<HTMLInputElement | null>(null);
  const [soundError, setSoundError] = useState<{ shapeId: string; message: string } | null>(null);

  useEffect(() => {
    if (palaces.length === 0) {
      void loadPalaces();
    }
  }, [loadPalaces, palaces.length]);

  const loadedRef = useRef<{ shapeId: string | null; values: Record<string, string> }>({ shapeId: null, values: {} });

  const syncFromSelectedShape = useCallback(() => {
    if (loadedRef.current.shapeId !== selectedShapeId) loadedRef.current = { shapeId: selectedShapeId, values: {} };
    // Runs on every autosave and canvas edit: a field whose saved value did not change keeps what is being typed in it.
    const load = <T extends string>(field: string, value: T, set: (value: T) => void) => {
      if (loadedRef.current.values[field] === value) return;
      loadedRef.current.values[field] = value;
      set(value);
    };
    if (!editorRef || !selectedShapeId) {
      loadedRef.current = { shapeId: null, values: {} };
      setTitle("");
      setAlias("");
      setContent("");
      setEdgeLabel("");
      setEdgeAlias("");
      setNodeKind("memory");
      setPortalPalaceId("");
      setPortalRouteId("");
      setAiSuggestion(null);
      setAiError(null);
      return;
    }

    const sh = editorRef.getShape(selectedShapeId as TLShapeId);
    if (!sh) {
      loadedRef.current = { shapeId: null, values: {} };
      setTitle("");
      setAlias("");
      setContent("");
      setEdgeLabel("");
      setEdgeAlias("");
      setNodeKind("memory");
      setPortalPalaceId("");
      setPortalRouteId("");
      setAiSuggestion(null);
      setAiError(null);
      return;
    }

    const meta = sh.meta as MemoryPalaceMeta;
    if (isMemoryNodeShape(sh)) {
      const resolvedTitle = resolveMemoryNodeTitle(sh);
      const resolvedPortal = resolvePortalDraft(meta, snapshotNodes);
      const storedNode = snapshotNodes.find((node) => node.id === meta.mpNodeId);
      load("title", resolvedTitle, setTitle);
      load("alias", meta.mpAlias ?? storedNode?.alias ?? "", setAlias);
      load("content", normalizeEditorHtml(meta.mpContent ?? ""), setContent);
      setEdgeLabel("");
      setEdgeAlias("");
      load("kind", resolvedPortal.kind, setNodeKind);
      load("portalPalace", resolvedPortal.portal?.targetPalaceId ?? "", setPortalPalaceId);
      load("portalRoute", resolvedPortal.portal?.targetRouteId ?? "", setPortalRouteId);
      setAiSuggestion(null);
      setAiError(null);
      return;
    }

    if (sh.type === "arrow") {
      const resolvedEdge = resolveEdgeMeta(editorRef, selectedShapeId as TLShapeId, meta, snapshotEdges);
      setTitle("");
      setAlias("");
      setContent("");
      load("edgeLabel", plainTextFromRichText((sh as { props?: { richText?: unknown } }).props?.richText), setEdgeLabel);
      load("edgeAlias", resolvedEdge.alias, setEdgeAlias);
      setNodeKind("memory");
      setPortalPalaceId("");
      setPortalRouteId("");
      setAiSuggestion(null);
      setAiError(null);
      return;
    }

    setTitle("");
    setAlias("");
    setContent("");
    setEdgeLabel("");
    setEdgeAlias("");
    setNodeKind("memory");
    setPortalPalaceId("");
    setPortalRouteId("");
    setAiSuggestion(null);
    setAiError(null);
  }, [editorRef, selectedShapeId, snapshotEdges, snapshotNodes]);

  useEffect(() => {
    syncFromSelectedShape();
  }, [syncFromSelectedShape]);

  useEffect(() => {
    if (!editorRef || !selectedShapeId) return;
    const unsubscribe = editorRef.store.listen(
      () => {
        syncFromSelectedShape();
      },
      { source: "user", scope: "document" },
    );
    return unsubscribe;
  }, [editorRef, selectedShapeId, syncFromSelectedShape]);

  useEffect(() => {
    let cancelled = false;

    async function loadRoutesForPortal() {
      if (!portalPalaceId) {
        setPortalRoutes([]);
        return;
      }

      setLoadingPortalRoutes(true);
      if (currentPalace?.id === portalPalaceId) {
        if (!cancelled) {
          setPortalRoutes(routes);
          setLoadingPortalRoutes(false);
        }
        return;
      }

      const snapshot = await palaceRepo.loadPalace(portalPalaceId);
      if (cancelled) return;
      setPortalRoutes(snapshot?.routes ?? []);
      setLoadingPortalRoutes(false);
    }

    void loadRoutesForPortal();
    return () => {
      cancelled = true;
    };
  }, [currentPalace?.id, portalPalaceId, routes]);

  useEffect(() => {
    if (!portalRouteId) return;
    if (loadingPortalRoutes) return;
    if (!portalPalaceId) return;
    if (portalRoutes.some((route) => route.id === portalRouteId)) return;
    setPortalRouteId("");
  }, [loadingPortalRoutes, portalPalaceId, portalRouteId, portalRoutes]);

  const portalPalaceOptions = useMemo(() => {
    return palaces
      .slice()
      .sort((a, b) => {
        const pathA = a.atlasPath?.trim() || "";
        const pathB = b.atlasPath?.trim() || "";
        if (pathA !== pathB) return pathA.localeCompare(pathB);
        return a.name.localeCompare(b.name);
      })
      .map((palace) => ({
        ...palace,
        label: palace.atlasPath?.trim() ? `${palace.atlasPath} / ${palace.name}` : palace.name,
      }));
  }, [palaces]);

  const selectedPortalPalace = portalPalaceOptions.find((palace) => palace.id === portalPalaceId) ?? null;
  const selectedPortalRoute = portalRoutes.find((route) => route.id === portalRouteId) ?? null;
  const portalDraft = useMemo<PalacePortalRef | null>(() => {
    if (nodeKind !== "portal") return null;
    return {
      targetPalaceId: portalPalaceId || undefined,
      targetPalaceName: selectedPortalPalace?.name,
      targetAtlasPath: selectedPortalPalace?.atlasPath ?? null,
      targetRouteId: portalRouteId || undefined,
      targetRouteName: selectedPortalRoute?.name,
    };
  }, [nodeKind, portalPalaceId, portalRouteId, selectedPortalPalace?.atlasPath, selectedPortalPalace?.name, selectedPortalRoute?.name]);

  const nextReviewInfo = useMemo(() => {
    if (!selectedShapeId || !editorRef) return null;
    const shape = editorRef.getShape(selectedShapeId as TLShapeId);
    const meta = (shape?.meta ?? {}) as MemoryPalaceMeta;
    if (!isMemoryNodeShape(shape) || !meta.mpNodeId) return null;
    const nowIso = new Date().toISOString();
    const node = cardNodeOf({
      title: resolveMemoryNodeTitle(shape),
      nedf: normalizeNedf(meta.mpNedf),
      storeRole: meta.mpStoreRole ?? null,
      address: meta.mpAddress ?? null,
    });
    const nodeLoci = loci
      .filter((locus) => locus.nodeId === meta.mpNodeId)
      .map((locus) => ({ routeId: locus.routeId, nextReviewAt: stopNextReviewAt(locus, node, nowIso) }));
    if (nodeLoci.length === 0) return null;
    const next = nodeLoci.map((locus) => locus.nextReviewAt).sort()[0];
    if (!next) return null;
    const routeId = nodeLoci.find((locus) => locus.nextReviewAt === next)?.routeId;
    return {
      nextReviewAt: next,
      routeName: routes.find((route) => route.id === routeId)?.name ?? null,
    };
  }, [editorRef, loci, routes, selectedShapeId]);

  const flashSavedIndicator = useCallback(() => {
    setShowSavedIndicator(true);
    if (savedIndicatorTimerRef.current) {
      clearTimeout(savedIndicatorTimerRef.current);
    }
    savedIndicatorTimerRef.current = setTimeout(() => {
      setShowSavedIndicator(false);
      savedIndicatorTimerRef.current = null;
    }, 1200);
  }, []);

  useEffect(() => {
    return () => {
      if (savedIndicatorTimerRef.current) {
        clearTimeout(savedIndicatorTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!contentEditorRef.current) return;
    if (contentEditorRef.current.innerHTML === content) return;
    contentEditorRef.current.innerHTML = content;
  }, [content]);

  const applyNodeChanges = useCallback(() => {
    if (!editorRef || !selectedShapeId) return;
    const shape = editorRef.getShape(selectedShapeId as TLShapeId);
    if (!isMemoryNodeShape(shape)) return;
    const prev = shape.meta as MemoryPalaceMeta;
    const nextMeta = applyPortalRefToMeta(
      { ...prev, mpTitle: title, mpAlias: alias, mpContent: content },
      nodeKind,
      portalDraft,
    );
    if (shape.type === "image") {
      // An image node has no label, colour, or fill props; its title and
      // kind live in meta alone.
      editorRef.updateShape({
        id: selectedShapeId as TLShapeId,
        type: "image",
        meta: nextMeta,
      });
    } else {
      const props = shape.props as { fill?: string; richText?: unknown };
      // A part of a picture does not print its title over the picture.
      const bare = props.fill === "none" && !plainTextFromRichText(props.richText);
      editorRef.updateShape({
        id: selectedShapeId as TLShapeId,
        type: "geo",
        meta: nextMeta,
        props: {
          ...shape.props,
          // Only a change of kind restyles the box: a part of a picture stays see-through.
          ...(nodeKind === nodeKindFromMeta(prev) ? {} : nodeKindProps(nodeKind)),
          ...(bare ? {} : { richText: toRichText(title || " ") }),
        },
      });
    }
    flashSavedIndicator();
  }, [alias, content, editorRef, flashSavedIndicator, nodeKind, portalDraft, selectedShapeId, title]);

  const applyEdgeChanges = useCallback(() => {
    if (!editorRef || !selectedShapeId) return;
    const shape = editorRef.getShape(selectedShapeId as TLShapeId);
    if (!shape || shape.type !== "arrow") return;
    editorRef.updateShape({
      id: selectedShapeId as TLShapeId,
      type: "arrow",
      meta: { ...(shape.meta as MemoryPalaceMeta), mpAlias: edgeAlias },
      props: { ...shape.props, richText: toRichText(edgeLabel || " ") },
    });
    flashSavedIndicator();
  }, [edgeAlias, edgeLabel, editorRef, flashSavedIndicator, selectedShapeId]);

  const runFormatCommand = (
    command: "bold" | "italic" | "underline" | "insertUnorderedList" | "insertOrderedList" | "insertImage",
    value?: string,
  ) => {
    if (!contentEditorRef.current) return;
    contentEditorRef.current.focus();
    document.execCommand(command, false, value);
    setContent(normalizeEditorHtml(contentEditorRef.current.innerHTML));
  };

  /** Changes the saved note of a node, also when another one is selected by now. */
  const changeNote = (shapeId: TLShapeId, change: (noteHtml: string) => string) => {
    const shape = editorRef?.getShape(shapeId);
    if (!editorRef || !isMemoryNodeShape(shape)) return;
    const meta = shape.meta as MemoryPalaceMeta;
    const mpContent = normalizeEditorHtml(change(meta.mpContent ?? ""));
    editorRef.updateShape({ id: shape.id, type: shape.type, meta: { ...meta, mpContent } });
    flashSavedIndicator();
  };

  const addSound = (shapeId: TLShapeId, file: File) => {
    const refuse = (message: string) => setSoundError({ shapeId, message });
    setSoundError(null);
    if (!file.type.startsWith("audio/")) return refuse("That is not a sound file.");
    if (file.size > MAX_SOUND_BYTES) return refuse("That sound is over 1 MB, about a minute of MP3. Use a shorter one.");
    const reader = new FileReader();
    reader.onerror = () => refuse("That file could not be read.");
    reader.onload = () => changeNote(shapeId, (note) => withSound(note, reader.result as string));
    reader.readAsDataURL(file);
  };

  const requestAiEncodingSuggestion = async () => {
    const plainContent = stripHtmlToText(content);
    if (!title.trim() && !plainContent.trim()) return;
    setAiError(null);
    setAiSuggestion(null);
    const apiKey = typeof window !== "undefined" ? window.localStorage.getItem(AI_KEY_STORAGE)?.trim() : null;
    if (!apiKey) {
      setAiError("AI encoding requires an API key. Add it in Settings.");
      return;
    }
    setAiLoading(true);
    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 280,
          temperature: 0.7,
          messages: [
            {
              role: "user",
              content: `Create one vivid memory-palace encoding for:\nTitle: ${title || "(none)"}\nContent: ${plainContent || "(none)"}\n\nReturn 3-5 concise sentences with concrete imagery, action, emotion, and one absurd anchor.`,
            },
          ],
        }),
      });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(body || `Request failed (${response.status})`);
      }
      const parsed = (await response.json()) as { content?: Array<{ text?: string }> };
      const suggestion = parsed.content?.map((entry) => entry.text ?? "").join("\n").trim();
      if (!suggestion) {
        throw new Error("No suggestion returned from AI service.");
      }
      setAiSuggestion(suggestion);
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Failed to generate encoding suggestion.");
    } finally {
      setAiLoading(false);
    }
  };

  const applyAiSuggestion = () => {
    if (!aiSuggestion) return;
    const encoded = `<p><strong>Encoding:</strong> ${aiSuggestion.replace(/\n/g, "<br/>")}</p>`;
    const next = normalizeEditorHtml(`${content}${encoded}`);
    setContent(next);
    if (contentEditorRef.current) {
      contentEditorRef.current.innerHTML = next;
    }
    setAiSuggestion(null);
    applyNodeChanges();
  };

  if (!editorRef || !selectedShapeId) {
    return (
      <div className="p-3 text-sm text-zinc-500">
        Select a memory node or edge to inspect its metadata.
      </div>
    );
  }

  const sh = editorRef.getShape(selectedShapeId as TLShapeId);
  if (!sh) {
    return (
      <div className="p-3 text-sm text-zinc-500">
        Select a memory node or edge to inspect its metadata.
      </div>
    );
  }

  const meta = sh.meta as MemoryPalaceMeta;

  // A recall walk hides this node, or the node at an end of this edge, until it is revealed.
  if (
    (isMemoryNodeShape(sh) && meta.mpNodeId && walkHidden.has(meta.mpNodeId)) ||
    (meta.mpSourceNodeId && walkHidden.has(meta.mpSourceNodeId)) ||
    (meta.mpTargetNodeId && walkHidden.has(meta.mpTargetNodeId))
  ) {
    return (
      <div className="p-3 text-sm text-zinc-500" data-testid="inspector-walk-hidden">
        Hidden until you reveal it in the walk.
      </div>
    );
  }

  if (isMemoryNodeShape(sh)) {
    const pictureShapeId =
      sh.type !== "image"
        ? ((picturePart(editorRef.store.allRecords(), sh.meta.mpNodeId)?.pictureShapeId ?? null) as TLShapeId | null)
        : // A turned picture has no parts (see picturePart).
          editorRef.getShapePageTransform(sh.id).rotation() === 0
          ? sh.id
          : null;
    const openLinkedPalace = async () => {
      if (!portalPalaceId) return;
      setOpeningPortal(true);
      try {
        await openPalace(portalPalaceId);
        if (portalRouteId) {
          usePalaceStore.getState().setWalkRoute(portalRouteId);
          usePalaceStore.getState().setWalkOpen(true);
        }
      } finally {
        setOpeningPortal(false);
      }
    };

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <div className="flex items-center justify-between">
          <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">Node</div>
          <div className="flex items-center gap-2">
            {showSavedIndicator ? <div className="text-[11px] text-emerald-300">Saved</div> : null}
            {encodeSpeeds.has(sh.meta.mpNodeId) ? <EncodeSpeedBadge speed={encodeSpeeds.get(sh.meta.mpNodeId)!} /> : null}
          </div>
        </div>
        <div>
          <Label htmlFor="mp-title">Title</Label>
          <Input
            id="mp-title"
            className="mt-1"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={applyNodeChanges}
          />
        </div>
        {pictureShapeId ? (
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                usePalaceStore.getState().hidePicturePart(pictureShapeId);
                // The new part is selected by now; its name is typed next.
                setTimeout(() => (document.getElementById("mp-title") as HTMLInputElement | null)?.select());
              }}
            >
              {sh.type === "image" ? "Hide a part" : "Hide another part"}
            </Button>
            <p className="mt-1 text-[11px] text-zinc-500">
              Adds a box: name it, then drag it over what to hide. Reviews cover it and ask what is there. Click a box's edge to
              select it again.
            </p>
          </div>
        ) : null}
        <ConceptGlyphField nodeId={meta.mpNodeId!} />
        <div>
          <Label htmlFor="mp-alias">Alias</Label>
          <Input
            id="mp-alias"
            className="mt-1"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            onBlur={applyNodeChanges}
          />
        </div>
        <div>
          <Label htmlFor="mp-node-kind">Type</Label>
          <select
            id="mp-node-kind"
            className="mt-1 block h-9 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100"
            value={nodeKind}
            onChange={(event) => setNodeKind(event.target.value as MemoryNodeKind)}
            onBlur={applyNodeChanges}
          >
            <option value="memory">Memory node</option>
            <option value="portal">Palace portal</option>
          </select>
        </div>
        <div>
          <Label htmlFor="mp-content">Content</Label>
          <div
            className="mt-1 rounded-md border border-zinc-700 bg-zinc-900/70"
            onFocus={() => setFormatBarVisible(true)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setFormatBarVisible(false);
              }
            }}
          >
            {formatBarVisible && (
              // Keep focus and the selection in the editor on mouse press: a blur would
              // save and re-render the content (dropping the selection) and, in WebKit,
              // where buttons don't take focus on click, hide this bar before the click lands.
              <div
                className="flex flex-wrap items-center gap-1 border-b border-zinc-800 px-2 py-1"
                onMouseDown={(event) => event.preventDefault()}
              >
                <Button type="button" size="sm" variant="ghost" onClick={() => runFormatCommand("bold")}>
                  Bold
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => runFormatCommand("italic")}>
                  Italic
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => runFormatCommand("underline")}>
                  Underline
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => runFormatCommand("insertUnorderedList")}>
                  Bullets
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => runFormatCommand("insertOrderedList")}>
                  Numbered
                </Button>
              </div>
            )}
            <div
              id="mp-content"
              ref={contentEditorRef}
              contentEditable
              suppressContentEditableWarning
              className="min-h-[108px] px-2 py-2 text-sm text-zinc-100 focus:outline-none [&_a]:cursor-pointer [&_a]:text-violet-400 [&_a]:underline"
              onInput={(event) => setContent(normalizeEditorHtml((event.currentTarget as HTMLDivElement).innerHTML))}
              onBlur={applyNodeChanges}
              onClick={(event) => {
                // Ctrl/Cmd+click opens links (plain click keeps the caret for editing).
                if (!event.ctrlKey && !event.metaKey) return;
                const anchor = (event.target as HTMLElement).closest?.("a[href]");
                const href = anchor?.getAttribute("href");
                if (!href) return;
                event.preventDefault();
                void openExternalUrl(href);
              }}
              onKeyDown={(event) => {
                if (event.key.toLowerCase() === "b" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  runFormatCommand("bold");
                  return;
                }
                if (event.key.toLowerCase() === "i" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  runFormatCommand("italic");
                  return;
                }
                if (event.key === " " && stripHtmlToText(contentEditorRef.current?.innerHTML ?? "").endsWith("-")) {
                  runFormatCommand("insertUnorderedList");
                }
              }}
              onPaste={(event) => {
                const items = Array.from(event.clipboardData?.items ?? []);
                const imageItem = items.find((item) => item.type.startsWith("image/"));
                const file = imageItem?.getAsFile();
                if (!file) return;
                event.preventDefault();
                const reader = new FileReader();
                reader.onload = () => {
                  const dataUrl = typeof reader.result === "string" ? reader.result : null;
                  if (!dataUrl) return;
                  runFormatCommand("insertImage", dataUrl);
                };
                reader.readAsDataURL(file);
              }}
            />
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">Ctrl+click a link to open it (Obsidian notes, web).</p>
          <input
            ref={soundInputRef}
            type="file"
            accept="audio/*"
            aria-label="Sound file"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // So that the same file can be picked again.
              event.target.value = "";
              if (file) addSound(sh.id, file);
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="mt-1"
            onClick={() => {
              // What is typed goes in first: the sound is added to the saved note.
              applyNodeChanges();
              soundInputRef.current?.click();
            }}
          >
            Add a sound
          </Button>
          {noteSounds(content).length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-1 mt-1"
              onClick={() => {
                applyNodeChanges();
                changeNote(sh.id, withoutSounds);
              }}
            >
              Remove sounds
            </Button>
          ) : null}
          <p className="mt-1 text-[11px] text-zinc-500">It plays when a review reveals this node.</p>
          {soundError?.shapeId === sh.id ? (
            <p role="alert" className="mt-1 text-xs text-red-300">
              {soundError.message}
            </p>
          ) : null}
        </div>

        {meta.mpStoreRole === "event" && meta.mpNodeId === labelHiddenNodeId ? (
          <ReadOnlyMetaField id="mp-store-address" label="Date" value="Hidden until revealed" />
        ) : meta.mpStoreRole === "event" ? (
          <TimelineEventFields nodeId={sh.meta.mpNodeId} dateLabel={meta.mpAddress ?? ""} />
        ) : meta.mpStoreRole === "date-image" ? (
          <ReadOnlyMetaField id="mp-store-address" label="Date" value={meta.mpAddress ?? ""} subvalue={STORE_ROLE_HINTS["date-image"]} />
        ) : meta.mpStoreRole ? (
          <ReadOnlyMetaField
            id="mp-store-address"
            label="Store address"
            value={meta.mpAddress ?? "Theme (not addressed)"}
            subvalue={STORE_ROLE_HINTS[meta.mpStoreRole]}
          />
        ) : null}

        <NedfSlotsEditor nodeId={sh.meta.mpNodeId} />

        <AttributesEditor nodeId={sh.meta.mpNodeId} />

        <NodeRouteMemberships nodeId={sh.meta.mpNodeId} />

        {nextReviewInfo ? (
          <ReadOnlyMetaField
            id="mp-next-review"
            label="Next review"
            value={new Date(nextReviewInfo.nextReviewAt).toLocaleString()}
            subvalue={nextReviewInfo.routeName ? `Route: ${nextReviewInfo.routeName}` : undefined}
          />
        ) : null}

        <CountShapeControls nodeId={sh.meta.mpNodeId} />

        {title.trim() || stripHtmlToText(content).trim() ? (
          <div className="rounded-md border border-zinc-800 bg-zinc-900/40 p-2">
            <Button type="button" size="sm" variant="secondary" disabled={aiLoading} onClick={() => void requestAiEncodingSuggestion()}>
              {aiLoading ? "Generating encoding..." : "Help me encode this"}
            </Button>
            {aiError ? (
              <div className="mt-2 text-xs text-amber-300">
                {aiError}{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => requestNavigation("settings")}
                >
                  Open Settings
                </button>
              </div>
            ) : null}
            {aiSuggestion ? (
              <div className="mt-2 rounded-md border border-violet-700/50 bg-violet-950/20 p-2 text-xs text-zinc-200">
                <div className="whitespace-pre-wrap">{aiSuggestion}</div>
                <div className="mt-2 flex gap-2">
                  <Button type="button" size="sm" onClick={applyAiSuggestion}>
                    Use this encoding
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAiSuggestion(null)}>
                    Dismiss
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {nodeKind === "portal" ? (
          <div className="space-y-3 rounded-md border border-zinc-800 bg-zinc-900/40 p-3">
            <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">Linked Palace</div>
            <div>
              <Label htmlFor="mp-portal-palace">Target palace</Label>
              <select
                id="mp-portal-palace"
                className="mt-1 block h-9 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100"
                value={portalPalaceId}
                onChange={(event) => setPortalPalaceId(event.target.value)}
                onBlur={applyNodeChanges}
              >
                <option value="">Select palace</option>
                {portalPalaceOptions.map((palace) => (
                  <option key={palace.id} value={palace.id}>
                    {palace.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="mp-portal-route">Target route</Label>
              <select
                id="mp-portal-route"
                className="mt-1 block h-9 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100"
                value={portalRouteId}
                onChange={(event) => setPortalRouteId(event.target.value)}
                disabled={!portalPalaceId || loadingPortalRoutes}
                onBlur={applyNodeChanges}
              >
                <option value="">
                  {loadingPortalRoutes ? "Loading routes..." : portalPalaceId ? "Open palace root" : "Choose palace first"}
                </option>
                {portalRoutes.map((route) => (
                  <option key={route.id} value={route.id}>
                    {route.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-2 py-2 text-xs leading-5 text-zinc-400">
              {portalDescriptor(portalDraft)}
            </div>
            <Button type="button" size="sm" variant="secondary" disabled={!portalPalaceId || openingPortal} onClick={() => void openLinkedPalace()}>
              {openingPortal ? "Opening..." : "Open linked palace"}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  if (sh.type === "arrow") {
    const resolvedEdge = resolveEdgeMeta(editorRef, selectedShapeId as TLShapeId, meta, snapshotEdges);
    const source = resolveNodeSummary(editorRef, resolvedEdge.sourceNodeId, snapshotNodes);
    const target = resolveNodeSummary(editorRef, resolvedEdge.targetNodeId, snapshotNodes);

    if (meta.mpEdgeKind === "confusion") {
      return (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
          <div className="text-xs font-medium uppercase tracking-wide text-orange-300">Confusion link</div>
          <p className="text-xs leading-5 text-zinc-400">
            {source.title} and {target.title} are easy to mix up. The link has no direction and no CAST meaning; a
            node's Distinguisher card asks which of the two it is. Delete the arrow to unlink them.
          </p>
          <ReadOnlyMetaField id="mp-edge-source" label="Between" value={source.title} subvalue={source.id} />
          <ReadOnlyMetaField id="mp-edge-target" label="And" value={target.title} subvalue={target.id} />
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <div className="flex items-center justify-between">
          <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">Edge</div>
          {showSavedIndicator ? <div className="text-[11px] text-emerald-300">Saved</div> : null}
        </div>
        <div>
          <Label htmlFor="mp-edge-label">Label</Label>
          <Input
            id="mp-edge-label"
            className="mt-1"
            value={edgeLabel}
            onChange={(e) => setEdgeLabel(e.target.value)}
            onBlur={applyEdgeChanges}
          />
        </div>
        {!resolvedEdge.hasGraphContext ? (
          <div className="rounded-md border border-amber-700/50 bg-amber-950/30 px-2 py-2 text-xs leading-5 text-amber-200">
            This arrow is missing live memory metadata. Showing whatever can be recovered from bindings and saved graph data.
          </div>
        ) : null}
        <div>
          <Label htmlFor="mp-edge-alias">Alias</Label>
          <Input
            id="mp-edge-alias"
            className="mt-1"
            value={edgeAlias}
            onChange={(e) => setEdgeAlias(e.target.value)}
            onBlur={applyEdgeChanges}
          />
        </div>
        <ReadOnlyMetaField
          id="mp-edge-source"
          label="From"
          value={source.alias ? `${source.title} (${source.alias})` : source.title}
          subvalue={source.id}
        />
        <ReadOnlyMetaField
          id="mp-edge-target"
          label="To"
          value={target.alias ? `${target.title} (${target.alias})` : target.title}
          subvalue={target.id}
        />
        <ReadOnlyMetaField id="mp-edge-c" label="C - Character" value={resolvedEdge.castAb || "None"} />
        <ReadOnlyMetaField id="mp-edge-a" label="A - Action" value={resolvedEdge.castCd || "None"} />
        <ReadOnlyMetaField id="mp-edge-s" label="S - Stream" value={resolvedEdge.castEf || "None"} />
        <ReadOnlyMetaField id="mp-edge-t" label="T - Time" value={resolvedEdge.castGh || "None"} />
      </div>
    );
  }

  // Images inserted before image nodes existed carry no node identity yet.
  if (sh.type === "image" && isNodeCapableShape(sh) && currentPalace) {
    return (
      <div className="flex w-72 shrink-0 flex-col gap-3 border-l border-zinc-800 bg-zinc-950 p-3 text-sm text-zinc-500">
        <div>This image is not a memory node yet.</div>
        <Button
          type="button"
          size="sm"
          onClick={() => {
            if (promoteImageShapeToNode(editorRef, currentPalace.id, sh as TLImageShape)) {
              // Setting the form state also re-renders into the node view.
              syncFromSelectedShape();
            }
          }}
        >
          Make it a node
        </Button>
      </div>
    );
  }

  return (
    <div className="p-3 text-sm text-zinc-500">
      Not a memory node or edge. Select a node or arrow to inspect it.
    </div>
  );
}
