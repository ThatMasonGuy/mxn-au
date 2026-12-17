// src/routers/modules/mainRoutes.js
import { ROLES } from '@/shared/constants/roles'

const accountPage = () => import('@/features/system/views/Login.vue')

function accountRoute(path, name, accountMode, title, alias = []) {
    return {
        path, name, alias, component: accountPage,
        meta: {
            accountMode, title, layout: 'default', noindex: true,
            requiresAuth: false, drawerVisible: false, requiresOverlay: false,
            description: 'Access your Tempest ID for MXN tools and games.'
        },
        beforeEnter(to) {
            if (location.origin === 'https://mxn-au.web.app' && to.query.returnToMxn === '1') {
                const target = to.path.startsWith('/ext/') ? '/ext/login?source=extension' : '/login'
                location.replace('https://mxn.au' + target)
                return false
            }
        }
    }
}

export default [
    {
        path: '/',
        name: 'MXNHome',
        component: () => import('@/features/home/views/MXNHome.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'MXN Home',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Page under construction.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/core-defense',
        name: 'CoreDefense',
        component: () => import('@/features/daily/views/CoreDefense.vue'),
        meta: {
            requiresAuth: false,
            title: 'Core Defense',
            layout: 'default',
        },
    },
    {
        path: '/satisfactory',
        name: 'Satisfactory',
        component: () => import('@/features/satisfactory/views/SatisfactorySchematic.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'Satisfactory',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Page under construction.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/bg',
        name: 'BackgroundPreview',
        component: () => import('@/shared/components/common/backgrounds/BackgroundPreview.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'MXN Home',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Page under construction.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/qr',
        name: 'QRGenerator',
        component: () => import('@/features/qr/views/MXNQR.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'QR Generator',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Page under construction.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/cod',
        name: 'CamoTracker',
        component: () => import('@/features/cod/views/CamoTracker.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'MXN COD',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Page under construction.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/cod/admin',
        name: 'CODAdmin',
        component: () => import('@/features/cod/views/WeaponAdmin.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'MXN COD',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Page under construction.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/daily',
        name: 'MXNDaily',
        component: () => import('@/features/daily/views/MXNDaily.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'MXN Daily',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Play MXN\'s daily Wordle, Flagle and Connections puzzles.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/casino',
        name: 'Casino',
        component: () => import('@/features/casino/views/Casino.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'MXN Casino',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Page under construction.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/casino/blackjack',
        name: 'Blackjack',
        component: () => import('@/features/casino/views/Blackjack.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'MXN Blackjack',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Page under construction.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/casino/roulette',
        name: 'Roulette',
        component: () => import('@/features/casino/views/Roulette.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'MXN Roulette',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'Page under construction.',
            badge: '',
            requiresOverlay: false,
        },
    },
    accountRoute('/login', 'TempestID', 'login', 'Sign in to Tempest ID'),
    accountRoute('/login/signup', 'TempestSignup', 'signup', 'Create a Tempest ID', ['/signup']),
    accountRoute('/login/forgot-password', 'TempestReset', 'reset', 'Reset your password', ['/forgot-password']),
    {
        path: '/unauth',
        name: 'Unauthorized',
        component: () => import('@/features/system/views/Unauthorized.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'Unauthorized',
            drawerRanking: null,
            drawerVisible: false,
            layout: 'default',
            description: 'You do not have access to view this page.',
            badge: '',
            requiresOverlay: false,
        },
    },
    accountRoute('/ext/login', 'ExtensionTempestID', 'login', 'Sign in to Tempest ID'),
    accountRoute('/ext/signup', 'ExtensionSignup', 'signup', 'Create a Tempest ID'),
    accountRoute('/ext/forgot-password', 'ExtensionReset', 'reset', 'Reset your password'),
    {
        path: '/analytics',
        name: 'AnalyticsPreferences',
        component: () => import('@/features/system/views/AnalyticsPreferences.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: 'Analytics & Privacy',
            drawerVisible: false,
            layout: 'default',
            description: 'Manage optional Google Analytics and review how MXN.au handles analytics data.',
            requiresOverlay: false,
        },
    },
    {
        path: '/404',
        name: '404',
        component: () => import('@/features/system/views/Error404.vue'),
        meta: {
            requiresAuth: false,
            role: null,
            title: '404 Not Found',
            drawerVisible: false,
            layout: 'default',
            description: 'Page not found.',
            badge: '',
            requiresOverlay: false,
        },
    },
    {
        path: '/:pathMatch(.*)*',
        name: 'NotFoundCatchAll',
        redirect: '/404',
    }
]
