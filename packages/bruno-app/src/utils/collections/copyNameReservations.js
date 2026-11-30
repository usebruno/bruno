import { nextCopyName } from '@usebruno/common/utils';

const reservationsByDirectory = new Map();

const removeReservation = (directory, reservation) => {
  const remaining = (reservationsByDirectory.get(directory) || []).filter((r) => r !== reservation);

  if (remaining.length) {
    reservationsByDirectory.set(directory, remaining);
  } else {
    reservationsByDirectory.delete(directory);
  }
};

export const reserveCopyName = (directory, sourceName, siblings = []) => {
  const siblingPathnames = new Set(siblings.map((sibling) => sibling.pathname));
  const pending = (reservationsByDirectory.get(directory) || []).filter((r) => !siblingPathnames.has(r.pathname));
  const takenNames = [...siblings.map((sibling) => sibling.name), ...pending.map((r) => r.name)];
  const reservation = { name: nextCopyName(sourceName, takenNames), pathname: null };

  reservationsByDirectory.set(directory, [...pending, reservation]);

  return {
    name: reservation.name,
    settle: (pathname) => {
      reservation.pathname = pathname;
    },
    release: () => removeReservation(directory, reservation)
  };
};
