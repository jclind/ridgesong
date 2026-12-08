/** The item at `index`, or an error when there is none. For places where the index is known to be in range. */
export function nth<Item>(items: readonly Item[], index: number): Item {
  if (index < 0 || index >= items.length || !Number.isInteger(index)) throw new RangeError(`No item at ${index}`);
  return items[index] as Item;
}
