// @/shared/stores/useMainStore.js
import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import { clearLegacyAuth } from './persistencePolicies'

export const useMainStore = defineStore('main', () => {
  // Only Firebase restores a session. A saved profile cannot establish access.
  clearLegacyAuth()
  const user = ref(null)
  const token = ref(null)

  // Computed helpers
  const isAuthenticated = computed(() => !!user.value)
  const userRoles = computed(() => user.value?.roles || [])
  const hasRole = computed(() => (role) => userRoles.value.includes(role))
  const hasPermission = computed(() => (permission) => user.value?.permissions?.[permission] || false)

  function setUser({ user: authUser, token: userToken }) {
    user.value = authUser
    token.value = userToken
  }

  function updateUser(updates) {
    if (user.value) {
      user.value = { ...user.value, ...updates }
    }
  }

  function clearAuth() {
    user.value = null
    token.value = null
  }

  return {
    // State
    user,
    token,
    // Computed
    isAuthenticated,
    userRoles,
    hasRole,
    hasPermission,
    // Actions
    setUser,
    updateUser,
    clearAuth
  }
})
