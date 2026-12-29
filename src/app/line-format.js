/** Turning lines into a list, a checklist, a heading, and back. */
const ITEM = /^(\s*)(?:- \[[ xX]\] |[-*+] |\d+\. |> )?/;

function eachLine(view, change) {
  const { state } = view;
  const seen = new Set();
  const changes = [];
  for (const { from, to } of state.selection.ranges) {
    for (let pos = from; pos <= to;) {
      const line = state.doc.lineAt(pos);
      if (!seen.has(line.from)) {
        seen.add(line.from);
        const made = change(line);
        if (made) changes.push(made);
      }
      pos = line.to + 1;
    }
  }
  if (!changes.length) return false;
  view.dispatch(state.update({ changes, userEvent: "input", scrollIntoView: true }));
  return true;
}

/** Put `mark` on each line, or take it off when every line has it. */
function toggleMark(view, mark, has) {
  const { state } = view;
  const { from, to } = state.selection.main;
  let all = true;
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) all &&= has.test(state.doc.line(n).text);
  return eachLine(view, (line) => {
    const [whole, indent] = ITEM.exec(line.text);
    return { from: line.from + indent.length, to: line.from + whole.length, insert: all ? "" : mark };
  });
}

export const toggleCheckbox = (view) => toggleMark(view, "- [ ] ", /^\s*- \[[ xX]\] /);
export const toggleBullets = (view) => toggleMark(view, "- ", /^\s*[-*+] (?!\[[ xX]\] )/);

/** None, large, medium, small, none. */
export const cycleHeading = (view) => eachLine(view, (line) => {
  const [marks] = /^#{0,6} ?/.exec(line.text);
  const level = marks.trim().length;
  return { from: line.from, to: line.from + (level ? marks.length : 0), insert: level >= 3 ? "" : `${"#".repeat(level + 1)} ` };
});
