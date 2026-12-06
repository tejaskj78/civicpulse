import { describe, expect, it } from "vitest";
import {
  WORLD_ROOM,
  bboxContains,
  gridCellDegrees,
  normalizeLng,
  roomsForBBox,
  splitLngRanges,
  tileFor,
  tileRoom,
} from "../src/geo.js";

describe("normalizeLng", () => {
  it("keeps in-range values", () => {
    expect(normalizeLng(77.5)).toBe(77.5);
    expect(normalizeLng(180)).toBe(180);
    expect(normalizeLng(-180)).toBe(-180);
  });
  it("wraps values past the date line", () => {
    expect(normalizeLng(190)).toBeCloseTo(-170);
    expect(normalizeLng(-190)).toBeCloseTo(170);
    expect(normalizeLng(540)).toBe(180);
  });
});

describe("splitLngRanges", () => {
  it("returns one range for a normal viewport", () => {
    expect(splitLngRanges(77, 78)).toEqual([{ west: 77, east: 78 }]);
  });
  it("splits a viewport crossing the antimeridian", () => {
    expect(splitLngRanges(170, -170)).toEqual([
      { west: 170, east: 180 },
      { west: -180, east: -170 },
    ]);
  });
  it("handles unnormalised east > 180", () => {
    expect(splitLngRanges(170, 190)).toEqual([
      { west: 170, east: 180 },
      { west: -180, east: expect.closeTo(-170) },
    ]);
  });
  it("collapses to the full world", () => {
    expect(splitLngRanges(-200, 200, true)).toEqual([{ west: -180, east: 180 }]);
  });
});

describe("bboxContains", () => {
  const fiji = { north: -15, south: -20, west: 177, east: -178 };
  it("includes points on both sides of the date line", () => {
    expect(bboxContains(fiji, -17, 179.5)).toBe(true);
    expect(bboxContains(fiji, -17, -179.5)).toBe(true);
  });
  it("excludes points outside", () => {
    expect(bboxContains(fiji, -17, 0)).toBe(false);
    expect(bboxContains(fiji, -10, 179.5)).toBe(false);
  });
});

describe("grid + tiles", () => {
  it("halves the grid cell each zoom level", () => {
    expect(gridCellDegrees(10) / gridCellDegrees(11)).toBeCloseTo(2);
    expect(gridCellDegrees(0)).toBeCloseTo(90);
  });
  it("computes the zoom-8 tile for Bengaluru", () => {
    expect(tileFor(12.9716, 77.5946)).toEqual({ x: 183, y: 118 });
    expect(tileRoom(12.9716, 77.5946)).toBe("geo:8:183:118");
  });
  it("lists tile rooms for a city viewport", () => {
    const rooms = roomsForBBox({ north: 13.1, south: 12.8, east: 77.8, west: 77.4 });
    expect(rooms).toContain("geo:8:183:118");
    expect(rooms.length).toBeLessThanOrEqual(4);
  });
  it("falls back to the world room for huge viewports", () => {
    expect(roomsForBBox({ north: 60, south: -60, east: 170, west: -170 })).toEqual([WORLD_ROOM]);
  });
});
