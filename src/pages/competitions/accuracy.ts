const percentage = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});

export function accuracy(correct: number, asked: number) {
  return asked ? percentage.format(correct / asked) : "—";
}
