import { Response } from 'express';

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export const ok = <T>(res: Response, data: T, meta?: unknown): void => {
  res.status(200).json({ data, ...(meta !== undefined ? { meta } : {}) });
};

export const created = <T>(res: Response, data: T, meta?: unknown): void => {
  res.status(201).json({ data, ...(meta !== undefined ? { meta } : {}) });
};

export const noContent = (res: Response): void => {
  res.status(204).send();
};

export const pageMeta = (page: number, pageSize: number, total: number): PageMeta => ({
  page,
  pageSize,
  total,
  totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
});
