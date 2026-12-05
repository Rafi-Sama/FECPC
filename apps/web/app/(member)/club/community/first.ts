/** The Ideas request for the default filters; the Ideas route renders its answer on the server. A plain module:
 *  a server page cannot read values exported from a client one. */
export const IDEAS_FIRST = {
  action: 'listIdeas',
  q: '',
  sort: 'top',
  mine: false,
  cursor: null,
  limit: 20,
} as const;
