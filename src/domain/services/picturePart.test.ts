import { describe, expect, it } from "vitest";
import { picturePart, savedPicturePart, savedPictures } from "./picturePart";

const geo = (nodeId: string, x: number, y: number, more: object = {}) => ({
  id: `shape:${nodeId}`, typeName: "shape", type: "geo", parentId: "page:1", x, y, rotation: 0,
  props: { w: 20, h: 10, growY: 0 }, meta: { mpNodeId: nodeId }, ...more,
});
const picture = (more: object = {}, props: object = {}) => ({
  id: "shape:pic", typeName: "shape", type: "image", parentId: "page:1", x: 100, y: 100, rotation: 0,
  props: { w: 200, h: 100, assetId: "asset:1", ...props }, meta: { mpNodeId: "pic" }, ...more,
});
const asset = { id: "asset:1", typeName: "asset", type: "image", props: { src: "data:heart", w: 400, h: 200 } };

describe("picturePart", () => {
  it("finds the picture under a box, and every box on it in fractions of the picture", () => {
    const part = picturePart([asset, picture(), geo("aorta", 120, 110), geo("vein", 280, 190), geo("beside", 400, 110)], "aorta");
    expect(part).toMatchObject({ pictureShapeId: "shape:pic", src: "data:heart", aspect: 2, crop: { x: 0, y: 0, w: 1, h: 1 } });
    expect(part!.boxes).toEqual(
      new Map([
        ["aorta", { x: 0.1, y: 0.1, w: 0.1, h: 0.1 }],
        ["vein", { x: 0.9, y: 0.9, w: 0.1, h: 0.1 }],
      ]),
    );
  });

  it("covers a turned box and a box in a group where they really lie", () => {
    const group = { id: "shape:g", typeName: "shape", type: "group", parentId: "page:1", x: 100, y: 100, rotation: 0, props: {} };
    const turned = geo("turned", 160, 120, { rotation: Math.PI / 2 });
    const part = picturePart([asset, picture(), group, geo("grouped", 20, 10, { parentId: "shape:g" }), turned], "grouped")!;
    expect(part.boxes.get("grouped")).toEqual({ x: 0.1, y: 0.1, w: 0.1, h: 0.1 });
    const box = part.boxes.get("turned")!;
    expect([box.x, box.y, box.w, box.h].map((n) => Number(n.toFixed(3)))).toEqual([0.25, 0.2, 0.05, 0.2]);
  });

  it("finds none for a box beside the picture, on another page, on a turned picture, or for the picture itself", () => {
    expect(picturePart([asset, picture(), geo("n", 400, 110)], "n")).toBeNull();
    expect(picturePart([asset, picture(), geo("n", 120, 110, { parentId: "page:2" })], "n")).toBeNull();
    expect(picturePart([asset, picture({ rotation: 1 }), geo("n", 120, 110)], "n")).toBeNull();
    expect(picturePart([asset, picture()], "pic")).toBeNull();
    // The palace background is an image, but not a node.
    expect(picturePart([asset, picture({ meta: { mpBackground: true } }), geo("n", 120, 110)], "n")).toBeNull();
  });

  it("reads a saved canvas, with the picture's crop, and survives one that is not readable", () => {
    const crop = { topLeft: { x: 0.25, y: 0 }, bottomRight: { x: 0.75, y: 1 } };
    const store = Object.fromEntries([asset, picture({}, { crop }), geo("n", 120, 110)].map((record) => [record.id, record]));
    expect(savedPicturePart(JSON.stringify({ document: { store } }), "n")?.crop).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
    expect(savedPicturePart('{"image"', "n")).toBeNull();
    expect(savedPicturePart(null, "n")).toBeNull();
  });
});

it("finds the picture of each picture node on a saved canvas", () => {
  const store = {
    a: { id: "asset:a", typeName: "asset", type: "image", props: { src: "data:image/png;base64,AA" } },
    b: { id: "shape:b", typeName: "shape", type: "image", props: { assetId: "asset:a" }, meta: { mpNodeId: "cell" } },
    c: { id: "shape:c", typeName: "shape", type: "image", props: { assetId: "asset:a" }, meta: {} },
    d: { id: "shape:d", typeName: "shape", type: "geo", props: {}, meta: { mpNodeId: "box" } },
  };
  expect([...savedPictures(JSON.stringify({ document: { store } }))]).toEqual([["cell", "data:image/png;base64,AA"]]);
  expect(savedPictures("{").size).toBe(0);
});
