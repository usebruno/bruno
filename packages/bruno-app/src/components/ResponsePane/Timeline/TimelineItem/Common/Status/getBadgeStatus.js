/** Maps an HTTP status code to a StatusBadge status. */
export const getBadgeStatus = (statusCode) => {
  if (statusCode >= 200 && statusCode < 300) return 'success';
  if (statusCode >= 300 && statusCode < 400) return 'warning';
  if (statusCode >= 400 && statusCode < 600) return 'danger';
  return 'muted';
};
