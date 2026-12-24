// react-native-web answers the Space key only on buttons. People choose with it too.
document.addEventListener('keydown', (e) => {
  const on = e.target;
  if (e.key !== ' ' || !(on instanceof HTMLElement)) return;
  if (!on.matches('[role=radio],[role=checkbox]')) return;
  e.preventDefault();
  on.click();
});

export {};
