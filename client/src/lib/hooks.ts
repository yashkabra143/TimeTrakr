import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as api from "./api";
import type { InsertProject, InsertDeduction, InsertCurrencySetting, InsertTimeEntry, InsertWithdrawal } from "@shared/schema";

// Current user
export function useCurrentUser() {
  return useQuery({
    queryKey: ["me"],
    queryFn: api.getCurrentUser,
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.updateUser,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useSendTestReminder() {
  return useMutation({
    mutationFn: api.sendTestReminder,
  });
}

// CSV Imports
export function useImportTimeEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (csv: string) => api.importTimeEntriesCSV(csv),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["entries"] }),
  });
}

export function useImportWithdrawals() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (csv: string) => api.importWithdrawalsCSV(csv),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["withdrawals"] }),
  });
}

// Projects
export function useProjects() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: api.getProjects,
  });
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (project: InsertProject) => api.createProject(project),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<InsertProject> }) => api.updateProject(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useDeleteProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteProject(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["entries"] });
    },
  });
}

// Deductions
export function useDeductions() {
  return useQuery({
    queryKey: ["deductions"],
    queryFn: api.getDeductions,
  });
}

export function useUpdateDeductions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<InsertDeduction>) => api.updateDeductions(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deductions"] });
    },
  });
}

// Currency Settings
export function useCurrencySettings() {
  return useQuery({
    queryKey: ["currency"],
    queryFn: api.getCurrencySettings,
    // The server refreshes the live rate (cached 10 min), so re-read it periodically.
    staleTime: 10 * 60 * 1000,
    refetchInterval: 10 * 60 * 1000,
  });
}

export function useUpdateCurrencySettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<InsertCurrencySetting>) => api.updateCurrencySettings(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["currency"] });
    },
  });
}

// Time Entries
export function useTimeEntries() {
  return useQuery({
    queryKey: ["entries"],
    queryFn: api.getTimeEntries,
  });
}

export function useCreateTimeEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entry: InsertTimeEntry) => api.createTimeEntry(entry),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["entries"] });
    },
  });
}

export function useUpdateTimeEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string } & Parameters<typeof api.updateTimeEntry>[1]) => api.updateTimeEntry(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["entries"] });
      queryClient.invalidateQueries({ queryKey: ["balance"] });
    },
  });
}

export function useDeleteTimeEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteTimeEntry(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["entries"] });
    },
  });
}

// Balance
export function useBalance() {
  return useQuery({
    queryKey: ["balance"],
    queryFn: api.getBalance,
  });
}

export function useSetAvailableFunds() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (amount: number) => api.setAvailableFunds(amount),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["balance"] });
    },
  });
}

// Withdrawals
export function useWithdrawals() {
  return useQuery({
    queryKey: ["withdrawals"],
    queryFn: api.getWithdrawals,
  });
}

export function useCreateWithdrawal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (withdrawal: InsertWithdrawal) => api.createWithdrawal(withdrawal),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["withdrawals"] });
      queryClient.invalidateQueries({ queryKey: ["balance"] });
    },
  });
}

export function useUpdateWithdrawalStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.updateWithdrawalStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["withdrawals"] });
    },
  });
}

export function useUpdateWithdrawal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string } & Parameters<typeof api.updateWithdrawal>[1]) => api.updateWithdrawal(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["withdrawals"] });
      queryClient.invalidateQueries({ queryKey: ["balance"] });
    },
  });
}

export function useDeleteWithdrawal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteWithdrawal(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["withdrawals"] });
      queryClient.invalidateQueries({ queryKey: ["balance"] });
    },
  });
}

// Subscriptions
export function useSubscriptionStatus() {
  return useQuery({
    queryKey: ["subscription-status"],
    queryFn: api.getSubscriptionStatus,
  });
}

export function useCreateSubscription() {
  return useMutation({
    mutationFn: (planType: "monthly" | "annual") => api.createSubscription(planType),
  });
}

export function useVerifySubscription() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.verifySubscription,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["me"] });
      queryClient.invalidateQueries({ queryKey: ["subscription-status"] });
    },
  });
}

export function useCancelSubscription() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.cancelSubscription,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["me"] });
      queryClient.invalidateQueries({ queryKey: ["subscription-status"] });
    },
  });
}

export function useIsPro(): boolean {
  const { data: user } = useCurrentUser();
  if (!user) return false;
  if (user.planType === "free") return false;
  if (user.planExpiresAt && new Date(user.planExpiresAt) <= new Date()) return false;
  return true;
}
