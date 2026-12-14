import { type Report } from '@/types/report';
import { stableJson } from '@/reporter/formatSchema';

export const generateJson = (report: Report): string => `${stableJson(report)}\n`;
