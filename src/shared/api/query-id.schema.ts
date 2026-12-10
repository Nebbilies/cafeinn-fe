import { z } from 'zod';

export const optionalIntId = z.string().trim().refine(value => value === '' || (
  /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2_147_483_647
));
