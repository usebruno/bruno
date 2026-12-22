const CHRISTMAS_START_MONTH = 11; // December
const CHRISTMAS_END_MONTH = 0; // January
const CHRISTMAS_END_DAY = 15;

export const isChristmasSeason = (date = new Date()) => {
  const month = date.getMonth();
  const day = date.getDate();

  if (month === CHRISTMAS_START_MONTH) return true;
  return month === CHRISTMAS_END_MONTH && day <= CHRISTMAS_END_DAY;
};
