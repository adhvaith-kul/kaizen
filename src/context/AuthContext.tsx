import React, { createContext, useState, useEffect, useContext } from 'react';
import { User, Group } from '../types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { backend } from '../services/backend';
import api from '../services/api';

interface AuthContextType {
  user: User | null;
  group: Group | null;
  groups: Group[];
  isLoading: boolean;
  login: (email: string, pass: string) => Promise<void>;
  signup: (username: string, email: string, pass: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshGroup: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setActiveGroup: (group: Group | null) => void;
}

export const AuthContext = createContext<AuthContextType>({} as AuthContextType);

const STORAGE_KEYS = {
  CURRENT_USER_ID: 'currentUser',
  CACHED_USER: 'cachedUser',
  CACHED_GROUP: 'cachedGroup',
  CACHED_GROUPS: 'cachedGroups',
};

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const initAuth = async () => {
      try {
        // 1. Instantly load cached session from storage (prevents any login flicker)
        const [cachedUserStr, cachedGroupStr, cachedGroupsStr] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.CACHED_USER),
          AsyncStorage.getItem(STORAGE_KEYS.CACHED_GROUP),
          AsyncStorage.getItem(STORAGE_KEYS.CACHED_GROUPS),
        ]);

        if (cachedUserStr) {
          try {
            const parsedUser = JSON.parse(cachedUserStr);
            if (parsedUser && parsedUser.id) {
              setUser(parsedUser);
            }
          } catch {}
        }

        if (cachedGroupStr) {
          try {
            setGroup(JSON.parse(cachedGroupStr));
          } catch {}
        }

        if (cachedGroupsStr) {
          try {
            setGroups(JSON.parse(cachedGroupsStr));
          } catch {}
        }

        // 2. Validate token and synchronize with backend
        const token = await api.getToken();
        if (token) {
          try {
            // Strict timeout to guarantee startup never blocks or hangs
            const currentUser = await Promise.race([
              backend.getMe(),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Auth startup timeout')), 3500)
              ),
            ]);
            if (currentUser && currentUser.id) {
              setUser(currentUser);
              await AsyncStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, currentUser.id);
              await AsyncStorage.setItem(STORAGE_KEYS.CACHED_USER, JSON.stringify(currentUser));

              const [g, gs] = await Promise.all([
                backend.getUserGroup(currentUser.id).catch(() => null),
                backend.getUserGroups(currentUser.id).catch(() => []),
              ]);

              setGroup(g);
              setGroups(gs || []);

              if (g) {
                await AsyncStorage.setItem(STORAGE_KEYS.CACHED_GROUP, JSON.stringify(g));
              }
              if (gs && gs.length > 0) {
                await AsyncStorage.setItem(STORAGE_KEYS.CACHED_GROUPS, JSON.stringify(gs));
              }
            } else {
              // Token was explicitly invalid/rejected by backend
              console.log('[AuthContext] Session expired or invalid, clearing credentials');
              setUser(null);
              setGroup(null);
              setGroups([]);
              await api.setToken(null);
              await Promise.all([
                AsyncStorage.removeItem(STORAGE_KEYS.CURRENT_USER_ID),
                AsyncStorage.removeItem(STORAGE_KEYS.CACHED_USER),
                AsyncStorage.removeItem(STORAGE_KEYS.CACHED_GROUP),
                AsyncStorage.removeItem(STORAGE_KEYS.CACHED_GROUPS),
              ]);
            }
          } catch (netErr: any) {
            // Temporary network/server offline error — retain existing cached session!
            console.warn('[AuthContext] Network unreachable on startup, retaining offline session:', netErr.message);
          }
        } else {
          // No token saved
          setUser(null);
          setGroup(null);
          setGroups([]);
          await Promise.all([
            AsyncStorage.removeItem(STORAGE_KEYS.CURRENT_USER_ID),
            AsyncStorage.removeItem(STORAGE_KEYS.CACHED_USER),
            AsyncStorage.removeItem(STORAGE_KEYS.CACHED_GROUP),
            AsyncStorage.removeItem(STORAGE_KEYS.CACHED_GROUPS),
          ]);
        }
      } catch (err) {
        console.error('[AuthContext] Failed to initialize auth state:', err);
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, []);

  const login = async (email: string, pass: string) => {
    const u = await backend.login(email, pass);
    setUser(u);
    await AsyncStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, u.id);
    await AsyncStorage.setItem(STORAGE_KEYS.CACHED_USER, JSON.stringify(u));

    const [g, gs] = await Promise.all([
      backend.getUserGroup(u.id).catch(() => null),
      backend.getUserGroups(u.id).catch(() => []),
    ]);

    setGroup(g);
    setGroups(gs || []);

    if (g) {
      await AsyncStorage.setItem(STORAGE_KEYS.CACHED_GROUP, JSON.stringify(g));
    }
    if (gs && gs.length > 0) {
      await AsyncStorage.setItem(STORAGE_KEYS.CACHED_GROUPS, JSON.stringify(gs));
    }
  };

  const signup = async (username: string, email: string, pass: string) => {
    const u = await backend.signup(username, email, pass);
    setUser(u);
    await AsyncStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, u.id);
    await AsyncStorage.setItem(STORAGE_KEYS.CACHED_USER, JSON.stringify(u));

    const [g, gs] = await Promise.all([
      backend.getUserGroup(u.id).catch(() => null),
      backend.getUserGroups(u.id).catch(() => []),
    ]);

    setGroup(g);
    setGroups(gs || []);

    if (g) {
      await AsyncStorage.setItem(STORAGE_KEYS.CACHED_GROUP, JSON.stringify(g));
    }
    if (gs && gs.length > 0) {
      await AsyncStorage.setItem(STORAGE_KEYS.CACHED_GROUPS, JSON.stringify(gs));
    }
  };

  const logout = async () => {
    setUser(null);
    setGroup(null);
    setGroups([]);
    await api.setToken(null);
    await Promise.all([
      AsyncStorage.removeItem(STORAGE_KEYS.CURRENT_USER_ID),
      AsyncStorage.removeItem(STORAGE_KEYS.CACHED_USER),
      AsyncStorage.removeItem(STORAGE_KEYS.CACHED_GROUP),
      AsyncStorage.removeItem(STORAGE_KEYS.CACHED_GROUPS),
    ]);
  };

  const refreshGroup = async () => {
    if (user) {
      const [g, gs] = await Promise.all([
        backend.getUserGroup(user.id).catch(() => null),
        backend.getUserGroups(user.id).catch(() => []),
      ]);
      setGroup(g);
      setGroups(gs || []);
      if (g) await AsyncStorage.setItem(STORAGE_KEYS.CACHED_GROUP, JSON.stringify(g));
      if (gs && gs.length > 0) await AsyncStorage.setItem(STORAGE_KEYS.CACHED_GROUPS, JSON.stringify(gs));
    }
  };

  const refreshUser = async () => {
    if (user) {
      const u = await backend.getUser(user.id).catch(() => null);
      if (u) {
        setUser(u);
        await AsyncStorage.setItem(STORAGE_KEYS.CACHED_USER, JSON.stringify(u));
      }
    }
  };

  const setActiveGroup = (g: Group | null) => {
    setGroup(g);
    if (g) {
      AsyncStorage.setItem(STORAGE_KEYS.CACHED_GROUP, JSON.stringify(g)).catch(() => {});
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        group,
        groups,
        isLoading,
        login,
        signup,
        logout,
        refreshGroup,
        refreshUser,
        setActiveGroup,
      }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
