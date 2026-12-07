export function chooseRoot({ start, upwards, sessionDir }, checkouts) {
  const repository = upwards.find(checkouts.holdsRepository);
  if (repository) return checkouts.mainCheckout(repository);
  if (upwards.includes(sessionDir)) return sessionDir;
  return upwards.find(checkouts.holdsCorpus) ?? start;
}
