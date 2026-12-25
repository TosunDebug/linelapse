// shortcut: beyond MAX_EDITS the changed middle counts as fully replaced; add patience anchoring if real files hit it.
const MAX_EDITS = 3000;

/** Matched [oldIndex, newIndex] pairs, ascending (Myers, after trimming and dropping lines unique to one side). */
export function matchLines(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const inA = new Set(a.slice(start, endA));
  const inB = new Set(b.slice(start, endB));
  const ia = [];
  const ib = [];
  for (let i = start; i < endA; i++) if (inB.has(a[i])) ia.push(i);
  for (let j = start; j < endB; j++) if (inA.has(b[j])) ib.push(j);

  const pairs = [];
  for (let i = 0; i < start; i++) pairs.push([i, i]);
  for (const [x, y] of myers(ia.map((i) => a[i]), ib.map((j) => b[j]))) pairs.push([ia[x], ib[y]]);
  for (let i = endA, j = endB; i < a.length; i++, j++) pairs.push([i, j]);
  return pairs;
}

function myers(a, b) {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return [];
  const max = Math.min(n + m, MAX_EDITS);
  const v = new Int32Array(2 * max + 3);
  const zero = max + 1;
  const trace = [];
  for (let d = 0; d <= max; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[zero + k - 1] < v[zero + k + 1]) ? v[zero + k + 1] : v[zero + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[zero + k] = x;
      if (x >= n && y >= m) return backtrack(trace, n, m);
    }
    trace.push(v.slice(zero - d, zero + d + 1));
  }
  return [];
}

function backtrack(trace, x, y) {
  const pairs = [];
  for (let d = trace.length; d > 0; d--) {
    const prev = trace[d - 1]; // diagonal k lives at index k + d - 1
    const at = (k) => prev[k + d - 1];
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = at(prevK);
    const snakeStart = down ? prevX : prevX + 1;
    while (x > snakeStart) pairs.push([--x, --y]);
    x = prevX;
    y = prevX - prevK;
  }
  while (x > 0) pairs.push([--x, --y]);
  return pairs.reverse();
}

const tokens = (line) => line.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];

function dice(a, b) {
  if (!a.length || !b.length) return 0;
  const left = new Map();
  for (const t of a) left.set(t, (left.get(t) ?? 0) + 1);
  let common = 0;
  for (const t of b) {
    const count = left.get(t);
    if (count) {
      common++;
      left.set(t, count - 1);
    }
  }
  return (2 * common) / (a.length + b.length);
}

/** Order-preserving [removedIndex, addedIndex] pairs of lines that look like edits of each other. */
export function pairSimilar(removed, added, threshold = 0.5) {
  const n = removed.length;
  const m = added.length;
  if (!n || !m) return [];
  const a = removed.map(tokens);
  const b = added.map(tokens);
  const pairs = [];
  // shortcut: huge hunks pair greedily within a 20-line window instead of the optimal table.
  if (n * m > 40000) {
    for (let i = 0, j = 0; i < n && j < m; i++) {
      for (let k = j; k < Math.min(m, j + 20); k++) {
        if (dice(a[i], b[k]) >= threshold) {
          pairs.push([i, k]);
          j = k + 1;
          break;
        }
      }
    }
    return pairs;
  }
  const score = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const sim = a.map((x) => b.map((y) => dice(x, y)));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const take = sim[i][j] >= threshold ? sim[i][j] + score[i + 1][j + 1] : 0;
      score[i][j] = Math.max(take, score[i + 1][j], score[i][j + 1]);
    }
  }
  for (let i = 0, j = 0; i < n && j < m;) {
    if (sim[i][j] >= threshold && score[i][j] === sim[i][j] + score[i + 1][j + 1]) pairs.push([i++, j++]);
    else if (score[i][j] === score[i + 1][j]) i++;
    else j++;
  }
  return pairs;
}
