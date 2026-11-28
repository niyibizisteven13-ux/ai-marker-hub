// A native modal makes the exam inert for both keyboard and pointer input.
// The extension reads the same DOM marker from its isolated world.
export function screenSetupOpen() {
  return !!document.querySelector('dialog[data-myseb-screen-setup]:modal');
}
