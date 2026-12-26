import { AiMark } from '@bwenge/ui';
/** Something is on its way. One spinner for the whole app: the AI mark, trading sides. */
export const Spark = ({ size = 18 }: { size?: number }) => <AiMark size={size} busy />;
