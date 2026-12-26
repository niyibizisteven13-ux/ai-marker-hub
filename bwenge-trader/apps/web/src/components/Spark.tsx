import { Mark } from '@bwenge/ui';
/** What shows while the AI works: the mark, its two halves taking turns. */
export const Spark = ({ size = 18 }: { size?: number }) => <Mark size={size} busy />;
