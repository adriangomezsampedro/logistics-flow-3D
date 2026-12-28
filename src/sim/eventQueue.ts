/** Priority queue ordered by time, then rank, then insertion order. */
export interface QueuedEvent<T> {
  time: number;
  rank: number;
  order: number;
  data: T;
}

function before<T>(a: QueuedEvent<T>, b: QueuedEvent<T>): boolean {
  if (a.time !== b.time) return a.time < b.time;
  if (a.rank !== b.rank) return a.rank < b.rank;
  return a.order < b.order;
}

export class EventQueue<T> {
  private heap: QueuedEvent<T>[] = [];
  private inserted = 0;

  peek(): QueuedEvent<T> | undefined {
    return this.heap[0];
  }

  push(time: number, rank: number, data: T): void {
    const heap = this.heap;
    const event = { time, rank, order: this.inserted++, data };
    let i = heap.length;
    heap.push(event);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!before(event, heap[parent]!)) break;
      heap[i] = heap[parent]!;
      i = parent;
    }
    heap[i] = event;
  }

  pop(): QueuedEvent<T> | undefined {
    const heap = this.heap;
    const top = heap[0];
    const last = heap.pop();
    if (!top || !last || heap.length === 0) return top;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && before(heap[child + 1]!, heap[child]!)) child++;
      if (!before(heap[child]!, last)) break;
      heap[i] = heap[child]!;
      i = child;
    }
    heap[i] = last;
    return top;
  }
}
