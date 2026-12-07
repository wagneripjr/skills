export const definePort = (name, members) => (adapter) => {
  const missing = members.filter((member) => !(member in adapter));
  if (missing.length > 0) throw new Error(`the ${name} adapter lacks ${missing.join(', ')}`);
  return adapter;
};
