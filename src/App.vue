<template>
  <div id="app" class="flex flex-col bg-black text-white relative scroll-smooth">
    <TooltipProvider>

      <!-- Route Loading Screen -->
      <LoadingScreen :visible="isLoading" :message="loadingMessage" />

      <!-- Headers (TopHeroes only when overlay is required) -->
      <TopHeroesHeader v-if="showTopHeroesOverlay && layout === 'default'" />
      <TopHeroesAdminHeader v-else-if="showTopHeroesOverlay && layout === 'admin'" />

      <Toaster :viewport-class="route.name === 'MXNHome' ? 'top-[4.25rem]' : undefined" />
      <AnalyticsNotice v-if="!route.meta.accountMode" />

      <!-- Page Content -->
      <div class="flex-grow">
        <router-view v-if="!blocked" v-slot="{ Component, route }">
          <!-- Professional Layout Wrapper -->
          <ProfessionalLayout v-if="layout === 'professional'">
            <component :is="Component" :key="route.fullPath" ref="pageRef" />
          </ProfessionalLayout>

          <!-- Default Rendering -->
          <component v-else :is="Component" :key="route.meta.accountMode ? 'account' : route.fullPath" ref="pageRef" class="min-h-screen w-full" :class="{
            'pt-28 pb-32': showTopHeroesOverlay && (layout === 'default' || layout === 'admin')
          }" />
        </router-view>
      </div>

      <!-- Footers (TopHeroes only when overlay is required) -->
      <TopHeroesFooter v-if="showTopHeroesOverlay && layout === 'default'" :author="pageAuthor" />
      <TopHeroesAdminFooter v-else-if="showTopHeroesOverlay && layout === 'admin'" :author="pageAuthor" />

    </TooltipProvider>
  </div>
</template>

<script setup>
import { Toaster } from '@/shared/components/ui/toast'
import { TooltipProvider } from '@/shared/components/ui/tooltip'
import { ref, computed, watch, watchEffect, defineAsyncComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { checkRouteAccess } from '@/shared/utils/useRouteGuards'
import { useLoadingScreen } from '@/shared/composables/useLoadingScreen'
import LoadingScreen from '@/shared/components/common/LoadingScreen.vue'
import AnalyticsNotice from '@/shared/components/common/AnalyticsNotice.vue'

const { isLoading, loadingMessage } = useLoadingScreen()

// Lazy load layout components - only load when actually needed!
const TopHeroesHeader = defineAsyncComponent(() => 
  import('@/features/topheroes/components/TopHeroesHeader.vue')
)
const TopHeroesFooter = defineAsyncComponent(() => 
  import('@/features/topheroes/components/TopHeroesFooter.vue')
)
const TopHeroesAdminHeader = defineAsyncComponent(() => 
  import('@/features/topheroes/components/admin/TopHeroesAdminHeader.vue')
)
const TopHeroesAdminFooter = defineAsyncComponent(() => 
  import('@/features/topheroes/components/admin/TopHeroesAdminFooter.vue')
)
const ProfessionalLayout = defineAsyncComponent(() => 
  import('@/features/professional/components/ProfessionalLayout.vue')
)

const route = useRoute()
const router = useRouter()
// Route guards only run on navigation. A Firebase session can end in another
// tab while an already loaded record is still on screen.
const blocked = computed(() => checkRouteAccess(route, { notify: false }).redirect)
watch(blocked, redirect => {
    if (redirect) void router.replace(redirect)
})
const pageRef = ref(null)
const pageAuthor = ref('[VLR]Mason in s10154')

// Dynamic author pulling
watchEffect(() => {
  const exposed = pageRef.value?.exposed || pageRef.value
  pageAuthor.value = exposed?.author || '[VLR]Mason in s10154'
})

// Layout from meta (defaults to 'default')
const layout = computed(() => route.meta?.layout || 'default')

// Route must be under /topheroes
const isTopHeroes = computed(() => route.path?.startsWith('/topheroes'))

// Only show TopHeroes header/footer if path starts with /topheroes AND the page opts into the overlay
const showTopHeroesOverlay = computed(() => {
  return isTopHeroes.value && route.meta?.requiresOverlay === true
})
</script>

<style>
#app,
html,
body {
  min-height: 100dvh;
  background-color: black;
}
</style>
