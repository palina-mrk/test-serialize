/**
 * Jest-тесты для multiset_codec.js
 * Запуск: npm test
 */

import {
  compressionRatio,
  deserialize,
  naiveSerialize,
  serialize,
} from "./multiset_codec.js";

function sortedCopy(a) {
  return [...a].sort((x, y) => x - y);
}

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

function roundtrip(nums) {
  const compact = serialize(nums);
  expect(sortedCopy(deserialize(compact))).toEqual(sortedCopy(nums));
  return compact;
}

function printCase(name, naive, compact, ratio) {
  console.log(`\n[${name}]`);
  console.log(`naive: ${naive}`);
  console.log(`compact: ${compact}`);
  console.log(`ratio: ${ratio.toFixed(2)}`);
}

describe("multiset_codec", () => {
  describe("roundtrip", () => {
    it("сериализует и восстанавливает простой набор из 5 чисел", () => {
      const nums = [1, 2, 3, 4, 5];
      roundtrip(nums);
    });

    it.each([
      [50, 42],
      [100, 42],
      [500, 42],
      [1000, 42],
    ])("roundtrip для %i случайных чисел (seed offset)", (n, seedBase) => {
      const rng = mulberry32(seedBase + n);
      const nums = Array.from({ length: n }, () => randInt(rng, 1, 300));
      roundtrip(nums);
    });

    it("все 1-значные, 1000 шт.", () => {
      const a = Array.from({ length: 1000 }, (_, i) => (i % 9) + 1);
      roundtrip(a);
    });

    it("все 2-значные, 1000 шт.", () => {
      const b = Array.from({ length: 1000 }, (_, i) => 10 + (i % 90));
      roundtrip(b);
    });

    it("все 3-значные, 1000 шт.", () => {
      const rng = mulberry32(0);
      const c = [];
      for (let k = 0; k < 1000; k++) {
        if (c.length < 804) c.push(100 + (k % 201));
        else c.push(randInt(rng, 100, 300));
      }
      roundtrip(c.slice(0, 1000));
    });

    it("по 3 каждого из 1..300 (900 чисел)", () => {
      const nums = [];
      for (let v = 1; v <= 300; v++) nums.push(v, v, v);
      expect(nums.length).toBe(900);
      roundtrip(nums);
    });
  });

  describe("compressionRatio (относительно naive CSV)", () => {
    it("кейс с naive-строкой длиной 20 символов", () => {
      const nums = [1, 2, 3, 10, 10, 10, 10, 10];
      const naive = naiveSerialize(nums);
      const compact = serialize(nums);
      const r = compressionRatio(naive, compact);
      printCase("naive_len_20", naive, compact, r);
      expect(naive.length).toBe(20);
      expectSameMultiset(deserialize(compact), nums);
    });

    it("для малого n коэффициент может быть < 2 (накладные расходы)", () => {
      const nums = [1, 2, 3, 4, 5];
      const naive = naiveSerialize(nums);
      const compact = serialize(nums);
      const r = compressionRatio(naive, compact);
      printCase("simple_5", naive, compact, r);
      expect(r).toBeLessThan(1);
      expect(naive).toBe("1,2,3,4,5");
    });

    it.each([
      ["rand_50", () => {
        const rng = mulberry32(42 + 50);
        return Array.from({ length: 50 }, () => randInt(rng, 1, 300));
      }],
      ["rand_100", () => {
        const rng = mulberry32(42 + 100);
        return Array.from({ length: 100 }, () => randInt(rng, 1, 300));
      }],
      ["rand_500", () => {
        const rng = mulberry32(42 + 500);
        return Array.from({ length: 500 }, () => randInt(rng, 1, 300));
      }],
      ["rand_1000", () => {
        const rng = mulberry32(42 + 1000);
        return Array.from({ length: 1000 }, () => randInt(rng, 1, 300));
      }],
      [
        "all_1_digit_1000",
        () => Array.from({ length: 1000 }, (_, i) => (i % 9) + 1),
      ],
      [
        "all_2_digit_1000",
        () => Array.from({ length: 1000 }, (_, i) => 10 + (i % 90)),
      ],
      [
        "all_3_digit_1000",
        () => {
          const rng2 = mulberry32(1);
          const c = [];
          for (let k = 0; k < 1000; k++) {
            if (k < 804) c.push(100 + (k % 201));
            else c.push(randInt(rng2, 100, 300));
          }
          return c;
        },
      ],
      [
        "three_each_900",
        () => {
          const three = [];
          for (let v = 1; v <= 300; v++) three.push(v, v, v);
          return three;
        },
      ],
    ])("%s: сжатие не хуже 2× относительно naive", (name, makeNums) => {
      const nums = makeNums();
      const naive = naiveSerialize(nums);
      const compact = serialize(nums);
      const r = compressionRatio(naive, compact);
      printCase(name, naive, compact, r);
      expect(r).toBeGreaterThanOrEqual(2);
      expectSameMultiset(deserialize(compact), nums);
    });
  });

  describe("deserialize", () => {
    it("отклоняет строку без префикса M1:", () => {
      expect(() => deserialize("1,2,3")).toThrow("expected M1: or S1: prefix");
    });
  });
});

function expectSameMultiset(actual, expected) {
  expect(sortedCopy(actual)).toEqual(sortedCopy(expected));
}
