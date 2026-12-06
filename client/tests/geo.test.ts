import { describe, expect, it } from "vitest";
import { bboxContainsBBox, bboxContainsPoint, lngSpan, normalizeLng, padBBox, snapBBox, splitLngRanges } from "../src/lib/geo";

const blr = { north: 13.05, south: 12.9, east: 77.7, west: 77.5 };
const fiji = { north: -15, south: -20, west: 177, east: -178 };

describe("geo", () => {
  it("normalizes longitudes like the server", () => {
    expect(normalizeLng(190)).toBeCloseTo(-170);
    expect(normalizeLng(-190)).toBeCloseTo(170);
    expect(normalizeLng(540)).toBe(180);
  });
  it("splits antimeridian viewports", () => {
    expect(splitLngRanges(fiji)).toEqual([
      { west: 177, east: 180 },
      { west: -180, east: -178 },
    ]);
    expect(lngSpan(fiji)).toBe(5);
  });
  it("contains points across the date line", () => {
    expect(bboxContainsPoint(fiji, -17, 179)).toBe(true);
    expect(bboxContainsPoint(fiji, -17, -179)).toBe(true);
    expect(bboxContainsPoint(fiji, -17, 170)).toBe(false);
  });
  it("checks bbox containment", () => {
    expect(bboxContainsBBox(padBBox(blr, 0.25), blr)).toBe(true);
    expect(bboxContainsBBox(blr, padBBox(blr, 0.25))).toBe(false);
    expect(bboxContainsBBox(fiji, { north: -16, south: -18, west: 179, east: -179 })).toBe(true);
    expect(bboxContainsBBox(fiji, { north: -16, south: -18, west: 170, east: -179 })).toBe(false);
  });
  it("pads across the date line", () => {
    const p = padBBox({ north: -16, south: -18, west: 179, east: 179.9 }, 1);
    expect(p.west).toBeCloseTo(178.1);
    expect(p.east).toBeCloseTo(-179.2);
    expect(bboxContainsPoint(p, -17, -179.5)).toBe(true);
  });
  it("becomes world-wide when padding exceeds 360°", () => {
    expect(padBBox({ north: 60, south: -60, west: -170, east: 170 }, 0.25)).toMatchObject({ west: -180, east: 180 });
  });
  it("snaps outward so the snapped box still contains the view", () => {
    const s = snapBBox(blr, 0.05);
    expect(bboxContainsBBox(s, blr)).toBe(true);
    expect(s.north).toBeCloseTo(13.05);
    expect(s.west).toBeCloseTo(77.5);
  });
});
