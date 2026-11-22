/**
 * /api/admin/users API 集成测试
 * 测试管理员用户管理接口
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Use vi.hoisted to ensure mocks are initialized before module imports
const mocks = vi.hoisted(() => ({
    mockPrismaUser: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        /** 【2026-11-22】删除守卫改成"不许删最后一个管理员" ⇒ 要数管理员数量 */
        count: vi.fn(),
    },
    mockSession: {
        user: {
            id: 'admin-id',
            email: 'admin@localhost',
            role: 'admin',
        },
        expires: '2025-12-31',
    },
}));

// Mock Prisma client
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.mockPrismaUser,
    },
}));

// Mock next-auth
vi.mock('next-auth', () => ({
    getServerSession: vi.fn(() => Promise.resolve(mocks.mockSession)),
}));

vi.mock('@/lib/auth', () => ({
    authOptions: {},
}));

// Import after mocks
import { GET } from '@/app/api/admin/users/route';
import { PATCH, DELETE } from '@/app/api/admin/users/[id]/route';
import { getServerSession } from 'next-auth';

describe('/api/admin/users', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // Reset session to admin by default
        vi.mocked(getServerSession).mockResolvedValue(mocks.mockSession);
        /** 默认"家里不止一个管理员"，让不涉及数量守卫的用例不受影响 */
        mocks.mockPrismaUser.count.mockResolvedValue(2);
    });

    describe('GET /api/admin/users', () => {
        it('应该返回所有用户列表', async () => {
            const mockUsers = [
                {
                    id: 'user-1',
                    name: 'User 1',
                    email: 'user1@example.com',
                    role: 'user',
                    isActive: true,
                    createdAt: new Date(),
                    _count: { errorItems: 5, practiceRecords: 10 },
                },
                {
                    id: 'user-2',
                    name: 'User 2',
                    email: 'user2@example.com',
                    role: 'user',
                    isActive: false,
                    createdAt: new Date(),
                    _count: { errorItems: 0, practiceRecords: 0 },
                },
            ];
            mocks.mockPrismaUser.findMany.mockResolvedValue(mockUsers);

            const response = await GET();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data).toHaveLength(2);
            expect(data[0].email).toBe('user1@example.com');
        });

        it('应该拒绝非管理员访问', async () => {
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'user-id', email: 'user@example.com', role: 'user' },
                expires: '2025-12-31',
            });

            const response = await GET();

            expect(response.status).toBe(403);
        });

        it('应该拒绝未登录用户', async () => {
            vi.mocked(getServerSession).mockResolvedValue(null);

            const response = await GET();

            expect(response.status).toBe(403);
        });
    });

    describe('PATCH /api/admin/users/[id]', () => {
        it('应该成功禁用用户', async () => {
            const targetUser = {
                id: 'target-user-id',
                email: 'user@example.com',
                isActive: false,
            };
            mocks.mockPrismaUser.findUnique.mockResolvedValue(targetUser);
            mocks.mockPrismaUser.update.mockResolvedValue({ ...targetUser, isActive: false });

            const request = new Request('http://localhost/api/admin/users/target-user-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'target-user-id' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.isActive).toBe(false);
        });

        it('应该成功启用用户', async () => {
            const targetUser = {
                id: 'target-user-id',
                email: 'user@example.com',
                isActive: true,
            };
            mocks.mockPrismaUser.findUnique.mockResolvedValue(targetUser);
            mocks.mockPrismaUser.update.mockResolvedValue({ ...targetUser, isActive: true });

            const request = new Request('http://localhost/api/admin/users/target-user-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: true }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'target-user-id' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.isActive).toBe(true);
        });

        it('应该阻止禁用自己', async () => {
            const request = new Request('http://localhost/api/admin/users/admin-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot disable your own account');
        });

        it('应该阻止禁用超级管理员', async () => {
            const superAdmin = {
                id: 'super-admin-id',
                email: 'admin@localhost',
            };
            mocks.mockPrismaUser.findUnique.mockResolvedValue(superAdmin);

            // 使用另一个管理员身份尝试禁用超级管理员
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'another-admin-id', email: 'admin2@example.com', role: 'admin' },
                expires: '2025-12-31',
            });

            const request = new Request('http://localhost/api/admin/users/super-admin-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'super-admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot disable super admin');
        });

        it('应该拒绝非管理员访问', async () => {
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'user-id', email: 'user@example.com', role: 'user' },
                expires: '2025-12-31',
            });

            const request = new Request('http://localhost/api/admin/users/target-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'target-id' }) });

            expect(response.status).toBe(403);
        });
    });

    describe('DELETE /api/admin/users/[id]', () => {
        it('应该成功删除用户', async () => {
            const targetUser = {
                id: 'target-user-id',
                email: 'user@example.com',
                role: 'user',
            };
            mocks.mockPrismaUser.findUnique.mockResolvedValue(targetUser);
            mocks.mockPrismaUser.delete.mockResolvedValue(targetUser);

            const request = new Request('http://localhost/api/admin/users/target-user-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'target-user-id' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.email).toBe('user@example.com');
        });

        it('应该阻止删除自己', async () => {
            const request = new Request('http://localhost/api/admin/users/admin-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot delete your own account');
        });

        /**
         * 【2026-11-22】旧断言钉的是"按邮箱写死禁删 admin@localhost"。
         * 那条规则已被有意换掉：真正该护的是"不许删最后一个管理员"
         * （写死邮箱反而挡住了正常清理空壳测试账号）。
         * ⇒ 断言改成按数量判断；另起一条证明"还有别的管理员时可以删"。
         */
        it('应该阻止删除最后一个管理员', async () => {
            const lastAdmin = {
                id: 'super-admin-id',
                email: 'admin@localhost',
                role: 'admin',
            };
            mocks.mockPrismaUser.findUnique.mockResolvedValue(lastAdmin);
            mocks.mockPrismaUser.count.mockResolvedValue(1);

            // 使用另一个管理员身份
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'another-admin-id', email: 'admin2@example.com', role: 'admin' },
                expires: '2025-12-31',
            });

            const request = new Request('http://localhost/api/admin/users/super-admin-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'super-admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot delete the last admin');
        });

        it('还有其他管理员时，允许删除 admin@localhost（不再按邮箱写死）', async () => {
            const superAdmin = {
                id: 'super-admin-id',
                email: 'admin@localhost',
                role: 'admin',
            };
            mocks.mockPrismaUser.findUnique.mockResolvedValue(superAdmin);
            mocks.mockPrismaUser.count.mockResolvedValue(2);
            mocks.mockPrismaUser.delete.mockResolvedValue(superAdmin);

            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'another-admin-id', email: 'admin2@example.com', role: 'admin' },
                expires: '2025-12-31',
            });

            const request = new Request('http://localhost/api/admin/users/super-admin-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'super-admin-id' }) });

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaUser.delete).toHaveBeenCalled();
        });

        it('应该允许删除其他普通管理员', async () => {
            const otherAdmin = {
                id: 'other-admin-id',
                email: 'admin2@example.com',
                role: 'admin',
            };
            mocks.mockPrismaUser.findUnique.mockResolvedValue(otherAdmin);
            mocks.mockPrismaUser.delete.mockResolvedValue(otherAdmin);

            const request = new Request('http://localhost/api/admin/users/other-admin-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'other-admin-id' }) });

            expect(response.status).toBe(200);
        });

        it('应该拒绝非管理员访问', async () => {
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'user-id', email: 'user@example.com', role: 'user' },
                expires: '2025-12-31',
            });

            const request = new Request('http://localhost/api/admin/users/target-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'target-id' }) });

            expect(response.status).toBe(403);
        });
    });
});
