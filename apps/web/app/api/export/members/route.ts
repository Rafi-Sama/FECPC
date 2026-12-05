import { proxy } from '@/lib/api.ts';

// The CSV streams straight through from the API. POST exports only the members picked ({ ids }).
export const GET = (req: Request) => proxy(req, '/v1/exports/members');
export const POST = (req: Request) => proxy(req, '/v1/exports/members');
