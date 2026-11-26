import { useState, useMemo } from "react";
import { format, startOfMonth, endOfMonth, isAfter, isBefore, startOfDay, endOfDay, subDays, subMonths, startOfYear } from "date-fns";
import { useWithdrawals, useCreateWithdrawal, useUpdateWithdrawalStatus, useDeleteWithdrawal, useTimeEntries, useCurrencySettings, useBalance, useSetAvailableFunds } from "@/lib/hooks";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, CheckCircle, Calendar as CalendarIcon, Wallet, Download, ArrowUpDown, TrendingUp, Upload, X, SlidersHorizontal, Pencil, Check } from "lucide-react";
import { CsvImportDialog } from "@/components/csv-import-dialog";
import { EditWithdrawalDialog } from "@/components/edit-withdrawal-dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

const formSchema = z.object({
    netEarnings: z.coerce.number().min(0.01, "Amount must be at least 0.01"),
    transactionFee: z.coerce.number().min(0, "Fee cannot be negative").default(0.99),
    withdrawalDate: z.coerce.date({ required_error: "Withdrawal date is required" })
        .refine((d) => d <= endOfDay(new Date()), "Date cannot be in the future"),
    notes: z.string().max(500).optional(),
}).refine((v) => v.netEarnings > v.transactionFee, {
    path: ["netEarnings"],
    message: "Amount must be more than the transaction fee",
});

/**
 * INR for a withdrawal: the amount saved in its notes ("₹60,202.76"), else its
 * amount at the rate saved in its notes ("Upwork rate 93.0304"), else an
 * estimate at today's rate.
 */
function withdrawalInr(amountUsd: number, notes: string | null | undefined, currentRate: number) {
    const saved = notes?.match(/₹\s*([\d,]+(?:\.\d+)?)/);
    if (saved) return { inr: Number(saved[1].replace(/,/g, "")), estimate: false };
    const rate = notes?.match(/Upwork rate\s+([\d.]+)/i);
    if (rate) return { inr: amountUsd * Number(rate[1]), estimate: false };
    return { inr: amountUsd * currentRate, estimate: true };
}

const formatInr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatUsd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type SortField = "date" | "amount" | "status";
type SortOrder = "asc" | "desc";

export default function History() {
    const { data: withdrawals = [], isLoading: isLoadingWithdrawals } = useWithdrawals();
    const { data: timeEntries = [], isLoading: isLoadingEntries } = useTimeEntries();
    const { data: currencySettings } = useCurrencySettings();
    const { data: balanceData } = useBalance();
    const setAvailableFunds = useSetAvailableFunds();

    const createWithdrawal = useCreateWithdrawal();
    const updateStatus = useUpdateWithdrawalStatus();
    const deleteWithdrawal = useDeleteWithdrawal();
    const { toast } = useToast();
    const [open, setOpen] = useState(false);
    const [confirmStatusId, setConfirmStatusId] = useState<string | null>(null);
    const [confirmStatusValue, setConfirmStatusValue] = useState<string | null>(null);
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [editingWithdrawalId, setEditingWithdrawalId] = useState<string | null>(null);

    // Filter & Sort States
    const [statusFilter, setStatusFilter] = useState<"all" | "received" | "pending">("all");
    const [sortField, setSortField] = useState<SortField>("date");
    const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
    const [dateFrom, setDateFrom] = useState<string>("");
    const [dateTo, setDateTo] = useState<string>("");
    const [activePreset, setActivePreset] = useState<string>("all");
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [editingFunds, setEditingFunds] = useState(false);
    const [fundsInput, setFundsInput] = useState("");

    const DATE_PRESETS = [
      { label: "All Time",     value: "all" },
      { label: "This Month",   value: "this_month" },
      { label: "Last Month",   value: "last_month" },
      { label: "Last 3 Mo.",   value: "last_3mo" },
      { label: "This Year",    value: "this_year" },
      { label: "Last 30 Days", value: "last_30" },
      { label: "Last 90 Days", value: "last_90" },
      { label: "Custom",       value: "custom" },
    ];

    function applyPreset(preset: string) {
      setActivePreset(preset);
      setCurrentPage(1);
      const today = new Date();
      const fmt = (d: Date) => format(d, "yyyy-MM-dd");
      switch (preset) {
        case "all":        setDateFrom(""); setDateTo(""); break;
        case "this_month": setDateFrom(fmt(startOfMonth(today))); setDateTo(fmt(today)); break;
        case "last_month": {
          const lm = subMonths(today, 1);
          setDateFrom(fmt(startOfMonth(lm)));
          setDateTo(fmt(endOfMonth(lm)));
          break;
        }
        case "last_3mo":   setDateFrom(fmt(subMonths(today, 3)));  setDateTo(fmt(today)); break;
        case "this_year":  setDateFrom(fmt(startOfYear(today)));   setDateTo(fmt(today)); break;
        case "last_30":    setDateFrom(fmt(subDays(today, 30)));   setDateTo(fmt(today)); break;
        case "last_90":    setDateFrom(fmt(subDays(today, 90)));   setDateTo(fmt(today)); break;
        case "custom":     break; // user fills manually
      }
    }

    // Available funds: manually set Upwork balance (server); fall back to client calc
    const totalEarnings = timeEntries.reduce((sum, entry) => sum + (entry.netUsd || 0), 0);
    const totalWithdrawn = withdrawals.reduce((sum, w) => sum + (w.netEarnings || 0), 0);
    const availableBalance = Math.max(0, totalEarnings - totalWithdrawn);
    const availableFunds = balanceData?.availableFunds ?? null;

    async function handleSaveFunds() {
        const val = parseFloat(fundsInput);
        if (isNaN(val) || val < 0) return;
        await setAvailableFunds.mutateAsync(val);
        setEditingFunds(false);
        toast({ title: "Available funds updated", description: `Set to ${formatUsd(val)}` });
    }

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            netEarnings: 0,
            transactionFee: 0.99,
            withdrawalDate: new Date(),
            notes: "",
        },
    });

    const watchedNetEarnings = form.watch("netEarnings");
    const watchedTransactionFee = form.watch("transactionFee");
    const calculatedWithdrawalAmount = Math.max(0, (watchedNetEarnings || 0) - (watchedTransactionFee || 0));

    async function onSubmit(values: z.infer<typeof formSchema>) {
        try {
            const withdrawLimit = availableFunds ?? availableBalance;
            if (values.netEarnings > withdrawLimit + 0.01) {
                toast({
                    title: "Insufficient Funds",
                    description: `You can only withdraw up to ${formatUsd(withdrawLimit)}`,
                    variant: "destructive",
                });
                return;
            }

            const withdrawalAmount = values.netEarnings - values.transactionFee;

            await createWithdrawal.mutateAsync({
                netEarnings: values.netEarnings,
                transactionFee: values.transactionFee,
                withdrawalAmount,
                withdrawalDate: values.withdrawalDate,
                paymentStatus: "pending",
                notes: values.notes || "",
            });

            toast({
                title: "Withdrawal Created",
                description: `Withdrawal of ${formatUsd(withdrawalAmount)} has been logged.`,
            });

            form.reset({
                netEarnings: 0,
                transactionFee: 0.99,
                withdrawalDate: new Date(),
                notes: "",
            });
            setOpen(false);
        } catch (error) {
            toast({
                title: "Could not save withdrawal",
                description: error instanceof Error ? error.message : "Please try again.",
                variant: "destructive",
            });
        }
    }

    const handleStatusUpdate = async (id: string, currentStatus: string) => {
        setConfirmStatusId(id);
        setConfirmStatusValue(currentStatus);
    };

    const confirmStatusChange = async () => {
        if (!confirmStatusId || !confirmStatusValue) return;
        const newStatus = confirmStatusValue === "pending" ? "received" : "pending";
        try {
            await updateStatus.mutateAsync({ id: confirmStatusId, status: newStatus });
            toast({
                title: "Status Updated",
                description: `Payment status changed to ${newStatus}.`,
            });
            setConfirmStatusId(null);
            setConfirmStatusValue(null);
        } catch (error) {
            toast({
                title: "Error",
                description: "Failed to update status.",
                variant: "destructive",
            });
        }
    };

    const handleDelete = (id: string) => {
        setConfirmDeleteId(id);
    };

    const confirmDelete = async () => {
        if (!confirmDeleteId) return;
        try {
            await deleteWithdrawal.mutateAsync(confirmDeleteId);
            toast({
                title: "Withdrawal Deleted",
                description: "The withdrawal record has been removed.",
            });
            setConfirmDeleteId(null);
        } catch (error) {
            toast({
                title: "Error",
                description: "Failed to delete withdrawal.",
                variant: "destructive",
            });
        }
    };

    const handleBulkStatusUpdate = async (newStatus: string) => {
        if (selectedIds.size === 0) return;
        try {
            await Promise.all(
                Array.from(selectedIds).map(id =>
                    updateStatus.mutateAsync({ id, status: newStatus })
                )
            );
            toast({
                title: "Status Updated",
                description: `${selectedIds.size} withdrawal(s) status changed to ${newStatus}.`,
            });
            setSelectedIds(new Set());
        } catch (error) {
            toast({
                title: "Error",
                description: "Failed to update status.",
                variant: "destructive",
            });
        }
    };

    // Filter & Sort Logic
    const filteredAndSortedWithdrawals = useMemo(() => {
        let result = [...withdrawals];

        // Filter by status
        if (statusFilter !== "all") {
            result = result.filter(w => w.paymentStatus === statusFilter);
        }

        // Filter by date range
        if (dateFrom) {
            const fromDate = startOfDay(new Date(dateFrom));
            result = result.filter(w => !isBefore(new Date(w.withdrawalDate), fromDate));
        }
        if (dateTo) {
            const toDate = endOfDay(new Date(dateTo));
            result = result.filter(w => !isAfter(new Date(w.withdrawalDate), toDate));
        }

        // Sort
        result.sort((a, b) => {
            let aVal: any;
            let bVal: any;

            switch (sortField) {
                case "date":
                    aVal = new Date(a.withdrawalDate).getTime();
                    bVal = new Date(b.withdrawalDate).getTime();
                    break;
                case "amount":
                    aVal = a.withdrawalAmount;
                    bVal = b.withdrawalAmount;
                    break;
                case "status":
                    aVal = a.paymentStatus;
                    bVal = b.paymentStatus;
                    break;
            }

            if (sortOrder === "asc") {
                return aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
            } else {
                return aVal < bVal ? 1 : aVal > bVal ? -1 : 0;
            }
        });

        return result;
    }, [withdrawals, statusFilter, dateFrom, dateTo, sortField, sortOrder]);

    // Pagination
    const paginatedWithdrawals = useMemo(() => {
        const startIndex = (currentPage - 1) * itemsPerPage;
        return filteredAndSortedWithdrawals.slice(startIndex, startIndex + itemsPerPage);
    }, [filteredAndSortedWithdrawals, currentPage]);

    const totalPages = Math.ceil(filteredAndSortedWithdrawals.length / itemsPerPage);

    // Summary Stats
    const stats = useMemo(() => {
        const filtered = filteredAndSortedWithdrawals;
        const total = filtered.reduce((sum, w) => sum + w.withdrawalAmount, 0);
        const avg = filtered.length > 0 ? total / filtered.length : 0;
        const pending = filtered.filter(w => w.paymentStatus === "pending").reduce((sum, w) => sum + w.withdrawalAmount, 0);
        const received = filtered.filter(w => w.paymentStatus === "received").reduce((sum, w) => sum + w.withdrawalAmount, 0);
        return { total, avg, pending, received, count: filtered.length };
    }, [filteredAndSortedWithdrawals]);

    // Chart Data - Last 30 days trend
    const chartData = useMemo(() => {
        const last30Days: { [key: string]: number } = {};
        const today = new Date();
        for (let i = 29; i >= 0; i--) {
            const date = new Date(today);
            date.setDate(date.getDate() - i);
            const dateStr = format(date, "MMM dd");
            last30Days[dateStr] = 0;
        }

        withdrawals.forEach(w => {
            const dateStr = format(new Date(w.withdrawalDate), "MMM dd");
            if (dateStr in last30Days) {
                last30Days[dateStr] += w.withdrawalAmount;
            }
        });

        return Object.entries(last30Days).map(([date, amount]) => ({ date, amount }));
    }, [withdrawals]);

    // Export to CSV
    const exportToCSV = () => {
        const headers = ["Date", "Net Earnings", "Fee", "Amount", "Status", "Notes"];
        const rows = filteredAndSortedWithdrawals.map(w => [
            format(new Date(w.withdrawalDate), "PPP"),
            w.netEarnings.toFixed(2),
            w.transactionFee.toFixed(2),
            w.withdrawalAmount.toFixed(2),
            w.paymentStatus,
            w.notes || "",
        ]);

        const csvContent = [
            headers.join(","),
            ...rows.map(row => row.map(cell => `"${cell}"`).join(",")),
        ].join("\n");

        const blob = new Blob([csvContent], { type: "text/csv" });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `withdrawals-${format(new Date(), "yyyy-MM-dd")}.csv`;
        a.click();
        window.URL.revokeObjectURL(url);
    };

    const isLoading = isLoadingWithdrawals || isLoadingEntries;
    const allSelected = selectedIds.size > 0 && selectedIds.size === paginatedWithdrawals.length;

    return (
        <div className="space-y-8">
            {/* Header Section */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight font-heading">Withdrawal History</h1>
                    <p className="text-muted-foreground">Track your payment withdrawals and transaction fees</p>
                </div>

                <div className="flex items-center gap-4 flex-wrap">
                    <Card className="bg-primary/5 border-primary/20 shadow-sm">
                        <CardContent className="p-4 flex items-center gap-3">
                            <div className="p-2 bg-primary/10 rounded-full text-primary">
                                <Wallet className="h-5 w-5" />
                            </div>
                            <div>
                                <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Upwork Available Funds</p>
                                {editingFunds ? (
                                    <div className="flex items-center gap-1 mt-0.5">
                                        <span className="text-primary font-bold">$</span>
                                        <input
                                            autoFocus
                                            aria-label="Upwork available funds in USD"
                                            type="number"
                                            step="0.01"
                                            className="w-24 text-lg font-bold font-heading text-primary bg-transparent border-b border-primary outline-none"
                                            value={fundsInput}
                                            onChange={e => setFundsInput(e.target.value)}
                                            onKeyDown={e => { if (e.key === "Enter") handleSaveFunds(); if (e.key === "Escape") setEditingFunds(false); }}
                                        />
                                        <button onClick={handleSaveFunds} aria-label="Save available funds" title="Save" className="text-primary hover:text-primary/70 ml-1">
                                            <Check className="h-4 w-4" />
                                        </button>
                                        <button onClick={() => setEditingFunds(false)} aria-label="Cancel editing available funds" title="Cancel" className="text-muted-foreground hover:text-foreground">
                                            <X className="h-4 w-4" />
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-2">
                                        <p className="text-xl font-bold font-heading text-primary">
                                            {formatUsd(availableFunds !== null ? availableFunds : availableBalance)}
                                        </p>
                                        <button
                                            onClick={() => { setFundsInput(availableFunds !== null ? availableFunds.toFixed(2) : availableBalance.toFixed(2)); setEditingFunds(true); }}
                                            className="text-muted-foreground hover:text-primary transition-colors"
                                            aria-label="Edit Upwork available funds"
                                            title="Edit Upwork available funds"
                                        >
                                            <Pencil className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                )}
                                <p className="text-xs text-muted-foreground mt-0.5" title="Net earnings from your time entries minus everything withdrawn. Upwork's real balance is updated by the Upwork sync or when you edit it.">
                                    {availableFunds !== null ? "Updates by Upwork sync · " : ""}Earned − withdrawn: {formatUsd(availableBalance)}
                                </p>
                            </div>
                        </CardContent>
                    </Card>

                    <div className="flex gap-2">
                        <CsvImportDialog
                          type="withdrawals"
                          trigger={
                            <Button variant="outline" size="lg" className="h-full">
                              <Upload className="mr-2 h-4 w-4" /> Import CSV
                            </Button>
                          }
                        />

                    <Dialog open={open} onOpenChange={setOpen}>
                        <DialogTrigger asChild>
                            <Button size="lg" className="shadow-lg shadow-primary/20 h-full">
                                <Plus className="mr-2 h-4 w-4" />
                                New Withdrawal
                            </Button>
                        </DialogTrigger>
                        <DialogContent className="sm:max-w-[500px]">
                            <DialogHeader>
                                <DialogTitle>Create Withdrawal</DialogTitle>
                                <DialogDescription>
                                    Record a new withdrawal. Available: <span className="font-bold text-primary">{formatUsd(availableFunds ?? availableBalance)}</span>
                                </DialogDescription>
                            </DialogHeader>
                            <Form {...form}>
                                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                                    <FormField
                                        control={form.control}
                                        name="netEarnings"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Withdrawal Amount (USD)</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        type="number"
                                                        step="0.01"
                                                        placeholder="0.00"
                                                        {...field}
                                                        onChange={e => field.onChange(parseFloat(e.target.value))}
                                                    />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />

                                    <FormField
                                        control={form.control}
                                        name="transactionFee"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Transaction Fee (USD)</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        type="number"
                                                        step="0.01"
                                                        placeholder="0.99"
                                                        {...field}
                                                        onChange={e => field.onChange(parseFloat(e.target.value))}
                                                    />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />

                                    <div className="p-4 bg-muted/50 rounded-lg space-y-2">
                                        <div className="flex justify-between items-center">
                                            <p className="text-sm text-muted-foreground">Amount to Receive</p>
                                            <div className="text-right">
                                                <p className="text-2xl font-bold text-green-600">{formatUsd(calculatedWithdrawalAmount)}</p>
                                                <p className="text-xs text-muted-foreground">
                                                    ≈ {formatInr(calculatedWithdrawalAmount * (currencySettings?.usdToInr || 84.0))}
                                                </p>
                                            </div>
                                        </div>
                                        <p className="text-xs text-muted-foreground text-right border-t border-border/50 pt-2 mt-2">
                                            {(watchedNetEarnings || 0) > 0 && (watchedNetEarnings || 0) <= (watchedTransactionFee || 0)
                                                ? "Amount must be more than the fee"
                                                : `${formatUsd(Number(watchedNetEarnings) || 0)} − ${formatUsd(Number(watchedTransactionFee) || 0)} fee = ${formatUsd(calculatedWithdrawalAmount)}`}
                                        </p>
                                    </div>

                                    <FormField
                                        control={form.control}
                                        name="withdrawalDate"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Withdrawal Date</FormLabel>
                                                <FormControl>
                                                    <div className="relative cursor-pointer">
                                                        <CalendarIcon className="absolute left-3 top-3 h-4 w-4 text-muted-foreground pointer-events-none" />
                                                        <Input
                                                            type="date"
                                                            className="pl-9 [&::-webkit-calendar-picker-indicator]:opacity-0 cursor-pointer"
                                                            value={field.value ? format(field.value, "yyyy-MM-dd") : ""}
                                                            onChange={(e) => {
                                                                const date = e.target.value ? new Date(e.target.value) : undefined;
                                                                field.onChange(date);
                                                            }}
                                                        />
                                                    </div>
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />

                                    <FormField
                                        control={form.control}
                                        name="notes"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Notes (Optional)</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="Payment reference or note (don't enter bank details)" maxLength={500} {...field} />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />

                                    <Button type="submit" className="w-full" disabled={createWithdrawal.isPending}>
                                        {createWithdrawal.isPending ? "Creating..." : "Create Withdrawal"}
                                    </Button>
                                </form>
                            </Form>
                        </DialogContent>
                    </Dialog>
                    </div>
                </div>
            </div>

            {/* Summary Stats */}
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
                <Card className="shadow-sm">
                    <CardContent className="pt-6">
                        <div className="space-y-2">
                            <p className="text-xs text-muted-foreground font-medium uppercase">Total Withdrawn</p>
                            <p className="text-2xl font-bold text-green-600">{formatUsd(stats.total)}</p>
                            <p className="text-xs text-muted-foreground">{stats.count} transaction{stats.count !== 1 ? 's' : ''}</p>
                        </div>
                    </CardContent>
                </Card>

                <Card className="shadow-sm">
                    <CardContent className="pt-6">
                        <div className="space-y-2">
                            <p className="text-xs text-muted-foreground font-medium uppercase">Avg. Amount</p>
                            <p className="text-2xl font-bold text-blue-600">{formatUsd(stats.avg)}</p>
                            <p className="text-xs text-muted-foreground">Per withdrawal</p>
                        </div>
                    </CardContent>
                </Card>

                <Card className="shadow-sm">
                    <CardContent className="pt-6">
                        <div className="space-y-2">
                            <p className="text-xs text-muted-foreground font-medium uppercase">Received</p>
                            <p className="text-2xl font-bold text-emerald-600">{formatUsd(stats.received)}</p>
                            <Badge className="w-fit mt-1 bg-emerald-600 text-white hover:bg-emerald-600">Received</Badge>
                        </div>
                    </CardContent>
                </Card>

                <Card className="shadow-sm">
                    <CardContent className="pt-6">
                        <div className="space-y-2">
                            <p className="text-xs text-muted-foreground font-medium uppercase">Pending</p>
                            <p className="text-2xl font-bold text-amber-600">{formatUsd(stats.pending)}</p>
                            <Badge variant="secondary" className="w-fit mt-1 bg-amber-100 text-amber-800 hover:bg-amber-100">Pending</Badge>
                        </div>
                    </CardContent>
                </Card>

                <Card className="shadow-sm">
                    <CardContent className="pt-6">
                        <div className="space-y-2">
                            <p className="text-xs text-muted-foreground font-medium uppercase">Efficiency</p>
                            <p className="text-2xl font-bold text-purple-600">
                                {stats.received > 0 ? ((stats.received / stats.total) * 100).toFixed(0) : 0}%
                            </p>
                            <p className="text-xs text-muted-foreground">Received rate</p>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Withdrawal Trends Chart */}
            <Card className="shadow-sm">
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <TrendingUp className="h-5 w-5" />
                        Withdrawal Trends (Last 30 Days)
                    </CardTitle>
                    <CardDescription>
                        Amount withdrawn over the past month
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {chartData.some(d => d.amount > 0) ? (
                        <ResponsiveContainer width="100%" height={300}>
                            <LineChart data={chartData}>
                                <XAxis
                                    dataKey="date"
                                    stroke="#888888"
                                    fontSize={12}
                                    tickLine={false}
                                    axisLine={false}
                                />
                                <YAxis
                                    stroke="#888888"
                                    fontSize={12}
                                    tickLine={false}
                                    axisLine={false}
                                    tickFormatter={(value) => `$${value}`}
                                />
                                <Tooltip
                                    contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                                    formatter={(value: number) => formatUsd(value)}
                                />
                                <Line
                                    type="monotone"
                                    dataKey="amount"
                                    stroke="hsl(var(--primary))"
                                    strokeWidth={3}
                                    dot={{ r: 4, fill: "hsl(var(--primary))" }}
                                    activeDot={{ r: 8 }}
                                />
                            </LineChart>
                        </ResponsiveContainer>
                    ) : (
                        <div className="h-80 flex items-center justify-center text-muted-foreground">
                            <p className="text-sm">No withdrawal data in the past 30 days</p>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* ── Filters ── */}
            <div className="bg-card border border-border/60 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-border/40 flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-semibold" style={{ fontFamily: "'Syne', sans-serif" }}>Filters</span>
                    {(dateFrom || dateTo || statusFilter !== "all") && (
                        <button
                            onClick={() => {
                                setDateFrom(""); setDateTo("");
                                setStatusFilter("all");
                                setActivePreset("all");
                                setCurrentPage(1);
                            }}
                            className="ml-auto flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                            style={{ fontFamily: "'Manrope', sans-serif" }}
                        >
                            <X className="w-3 h-3" /> Clear all
                        </button>
                    )}
                </div>

                <div className="px-5 py-4 space-y-4">
                    {/* Date presets */}
                    <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>
                            Date Range
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            {DATE_PRESETS.map(p => (
                                <button
                                    key={p.value}
                                    onClick={() => applyPreset(p.value)}
                                    className="px-3 h-7 rounded-lg text-xs font-semibold transition-all duration-150"
                                    style={{
                                        fontFamily: "'Manrope', sans-serif",
                                        background: activePreset === p.value ? "hsl(38,92%,50%)" : "hsl(220,15%,94%)",
                                        color: activePreset === p.value ? "hsl(228,25%,9%)" : "hsl(220,10%,45%)",
                                    }}
                                >
                                    {p.value === "custom" && <CalendarIcon className="inline w-3 h-3 mr-1 -mt-0.5" />}
                                    {p.label}
                                </button>
                            ))}
                        </div>

                        {/* Custom date inputs */}
                        {activePreset === "custom" && (
                            <div className="flex flex-wrap items-center gap-2 mt-2">
                                <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-border/60 bg-background">
                                    <CalendarIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                    <input
                                        type="date"
                                        value={dateFrom}
                                        onChange={e => { setDateFrom(e.target.value); setCurrentPage(1); }}
                                        className="text-xs border-none outline-none bg-transparent text-foreground"
                                        style={{ fontFamily: "'DM Mono', monospace" }}
                                    />
                                    <span className="text-muted-foreground text-xs">→</span>
                                    <input
                                        type="date"
                                        value={dateTo}
                                        onChange={e => { setDateTo(e.target.value); setCurrentPage(1); }}
                                        className="text-xs border-none outline-none bg-transparent text-foreground"
                                        style={{ fontFamily: "'DM Mono', monospace" }}
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Status + Sort row */}
                    <div className="flex flex-wrap gap-4 pt-1 border-t border-border/40">
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Status</p>
                            <div className="flex gap-1">
                                {["all", "received", "pending"].map(s => (
                                    <button
                                        key={s}
                                        onClick={() => { setStatusFilter(s as any); setCurrentPage(1); }}
                                        className="px-3 h-7 rounded-lg text-xs font-semibold capitalize transition-all duration-150"
                                        style={{
                                            fontFamily: "'Manrope', sans-serif",
                                            background: statusFilter === s ? "hsl(228,25%,12%)" : "hsl(220,15%,94%)",
                                            color: statusFilter === s ? "white" : "hsl(220,10%,45%)",
                                        }}
                                    >
                                        {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Sort By</p>
                            <div className="flex gap-1">
                                {[
                                    { v: "date",   l: "Date" },
                                    { v: "amount", l: "Amount" },
                                    { v: "status", l: "Status" },
                                ].map(s => (
                                    <button
                                        key={s.v}
                                        onClick={() => {
                                            if (sortField === s.v) setSortOrder(o => o === "asc" ? "desc" : "asc");
                                            else { setSortField(s.v as SortField); setSortOrder("desc"); }
                                        }}
                                        className="px-3 h-7 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all duration-150"
                                        style={{
                                            fontFamily: "'Manrope', sans-serif",
                                            background: sortField === s.v ? "hsl(228,25%,12%)" : "hsl(220,15%,94%)",
                                            color: sortField === s.v ? "white" : "hsl(220,10%,45%)",
                                        }}
                                    >
                                        {s.l}
                                        {sortField === s.v && (
                                            <ArrowUpDown className="w-3 h-3 opacity-70" />
                                        )}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Withdrawals List */}
            <Card className="shadow-sm">
                <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                        <CardTitle>All Withdrawals</CardTitle>
                        <CardDescription>
                            View and manage your withdrawal history ({stats.count} total)
                        </CardDescription>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                        {selectedIds.size > 0 && (
                            <>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleBulkStatusUpdate("received")}
                                >
                                    Mark {selectedIds.size} as Received
                                </Button>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleBulkStatusUpdate("pending")}
                                >
                                    Mark {selectedIds.size} as Pending
                                </Button>
                            </>
                        )}
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={exportToCSV}
                            disabled={filteredAndSortedWithdrawals.length === 0}
                        >
                            <Download className="h-4 w-4 mr-2" />
                            Export CSV
                        </Button>
                    </div>
                </CardHeader>
                <CardContent>
                    {isLoading ? (
                        <p className="text-center py-8 text-muted-foreground">Loading withdrawals...</p>
                    ) : filteredAndSortedWithdrawals.length === 0 ? (
                        <div className="text-center py-12 text-muted-foreground">
                            <p className="text-sm font-medium">No withdrawals found</p>
                            <p className="text-xs mt-1">Create your first withdrawal to start tracking</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {/* Select All Checkbox */}
                            <div className="flex items-center gap-2 pb-3 border-b border-border">
                                <Checkbox
                                    checked={allSelected}
                                    onCheckedChange={(checked) => {
                                        if (checked) {
                                            setSelectedIds(new Set(paginatedWithdrawals.map(w => w.id)));
                                        } else {
                                            setSelectedIds(new Set());
                                        }
                                    }}
                                />
                                <span className="text-xs text-muted-foreground">Select all on this page</span>
                            </div>

                            {/* Withdrawal Rows */}
                            {paginatedWithdrawals.map((withdrawal) => (
                                <div
                                    key={withdrawal.id}
                                    className="withdrawal-row"
                                >
                                    <Checkbox
                                        checked={selectedIds.has(withdrawal.id)}
                                        onCheckedChange={(checked) => {
                                            const newSelected = new Set(selectedIds);
                                            if (checked) {
                                                newSelected.add(withdrawal.id);
                                            } else {
                                                newSelected.delete(withdrawal.id);
                                            }
                                            setSelectedIds(newSelected);
                                        }}
                                    />

                                    <div className="withdrawal-content">
                                        <div className="withdrawal-details">
                                            <p className="withdrawal-date">
                                                {format(new Date(withdrawal.withdrawalDate), "PPP")}
                                            </p>
                                            <p className="withdrawal-meta">
                                                Before fee: {formatUsd(withdrawal.netEarnings)} · Fee: {formatUsd(withdrawal.transactionFee)}
                                            </p>
                                            {withdrawal.notes && (
                                                <p className="withdrawal-notes">{withdrawal.notes}</p>
                                            )}
                                        </div>
                                    </div>

                                    <div className="withdrawal-amount-status">
                                        <p className="withdrawal-amount">
                                            {formatUsd(withdrawal.withdrawalAmount)}
                                        </p>
                                        {(() => {
                                            const { inr, estimate } = withdrawalInr(withdrawal.withdrawalAmount, withdrawal.notes, currencySettings?.usdToInr || 84.0);
                                            return (
                                                <p className="withdrawal-amount-inr" title={estimate ? "Estimate at today's rate" : "At the rate on the withdrawal date"}>
                                                    {estimate ? "≈ " : ""}{formatInr(inr)}
                                                </p>
                                            );
                                        })()}
                                        <Badge
                                            variant={withdrawal.paymentStatus === "received" ? "default" : "secondary"}
                                            className={withdrawal.paymentStatus === "received" ? "bg-emerald-600 text-white hover:bg-emerald-600" : "bg-amber-100 text-amber-800 hover:bg-amber-100"}
                                        >
                                            {withdrawal.paymentStatus === "received" ? "Received" : "Pending"}
                                        </Badge>
                                    </div>

                                    <div className="withdrawal-actions">
                                        <Button
                                            size="icon"
                                            variant="outline"
                                            onClick={() => setEditingWithdrawalId(withdrawal.id)}
                                            title="Edit withdrawal"
                                            aria-label={`Edit withdrawal of ${formatUsd(withdrawal.withdrawalAmount)} on ${format(new Date(withdrawal.withdrawalDate), "d MMM yyyy")}`}
                                        >
                                            <Pencil className="h-4 w-4" />
                                        </Button>
                                        <Button
                                            size="icon"
                                            variant="outline"
                                            onClick={() => handleStatusUpdate(withdrawal.id, withdrawal.paymentStatus)}
                                            title={withdrawal.paymentStatus === "pending" ? "Mark as Received" : "Mark as Pending"}
                                            aria-label={`${withdrawal.paymentStatus === "pending" ? "Mark as received" : "Mark as pending"}: ${formatUsd(withdrawal.withdrawalAmount)} on ${format(new Date(withdrawal.withdrawalDate), "d MMM yyyy")}`}
                                            onContextMenu={(e) => e.preventDefault()}
                                        >
                                            <CheckCircle className="h-4 w-4" />
                                        </Button>
                                        <Button
                                            size="icon"
                                            variant="outline"
                                            onClick={() => handleDelete(withdrawal.id)}
                                            title="Delete Withdrawal"
                                            aria-label={`Delete withdrawal of ${formatUsd(withdrawal.withdrawalAmount)} on ${format(new Date(withdrawal.withdrawalDate), "d MMM yyyy")}`}
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </div>
                                </div>
                            ))}

                            {/* Pagination */}
                            {totalPages > 1 && (
                                <div className="flex items-center justify-between pt-4 border-t border-border">
                                    <p className="text-xs text-muted-foreground">
                                        Page {currentPage} of {totalPages}
                                    </p>
                                    <div className="flex gap-2">
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                                            disabled={currentPage === 1}
                                        >
                                            Previous
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                                            disabled={currentPage === totalPages}
                                        >
                                            Next
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Confirmation Dialog for Status Change */}
            <AlertDialog open={confirmStatusId !== null} onOpenChange={() => setConfirmStatusId(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Confirm Status Change</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to mark this withdrawal as {confirmStatusValue === "pending" ? "received" : "pending"}?
                            This action can be reversed anytime.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="flex gap-2">
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={confirmStatusChange}>
                            Confirm
                        </AlertDialogAction>
                    </div>
                </AlertDialogContent>
            </AlertDialog>

            {/* Confirmation Dialog for Delete */}
            <AlertDialog open={confirmDeleteId !== null} onOpenChange={() => setConfirmDeleteId(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete Withdrawal</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete this withdrawal? This action cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="flex gap-2">
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmDelete}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            Delete
                        </AlertDialogAction>
                    </div>
                </AlertDialogContent>
            </AlertDialog>
            <EditWithdrawalDialog
                withdrawal={withdrawals.find(w => w.id === editingWithdrawalId) ?? null}
                open={!!editingWithdrawalId}
                onOpenChange={(o) => { if (!o) setEditingWithdrawalId(null); }}
            />
        </div >
    );
}
