import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/auth/role_permissions.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/ui_primitives.dart';
import 'auth_provider.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _pinCtrl = TextEditingController();
  final _quickSearchCtrl = TextEditingController();
  bool _showPassword = false;
  final bool _pinMode = false;
  bool _rememberMe = false;
  String? _error;
  final List<QuickUser> _quickUsers = const [];
  String _selectedBranch = 'all';
  String _selectedRole = 'all';
  String? _quickLoadingId;

  @override
  void initState() {
    super.initState();
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _pinCtrl.dispose();
    _quickSearchCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _error = null);
    try {
      if (_pinMode) {
        await ref.read(authProvider.notifier).pinLogin(_pinCtrl.text);
      } else {
        await ref.read(authProvider.notifier).login(
              _emailCtrl.text,
              _passwordCtrl.text,
              rememberMe: _rememberMe,
            );
      }
      if (!mounted) return;
      final role = ref.read(authProvider).user?.role ?? UserRole.cashier;
      context.go(getLandingRoute(role));
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _handleQuickLogin(String userId) async {
    setState(() {
      _error = null;
      _quickLoadingId = userId;
    });
    try {
      await ref.read(authProvider.notifier).quickLogin(userId);
      if (!mounted) return;
      final role = ref.read(authProvider).user?.role ?? UserRole.cashier;
      context.go(getLandingRoute(role));
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _quickLoadingId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authProvider);
    final c = context.colors;
    final width = MediaQuery.sizeOf(context).width;
    final isWide = width >= 860 && _quickUsers.isNotEmpty;

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 28),
            child: ConstrainedBox(
              constraints: BoxConstraints(maxWidth: isWide ? 980 : 440),
              child: Column(
                children: [
                  Image.asset('assets/logo.png', width: 72, height: 72),
                  const SizedBox(height: 12),
                  const Text(
                    'Order It Up POS',
                    style: TextStyle(
                      fontSize: 24,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -0.4,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Sign in to manage your business',
                    style: TextStyle(fontSize: 13, color: c.mutedForeground),
                  ),
                  const SizedBox(height: 24),
                  if (isWide)
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(flex: 5, child: _buildLoginCard(auth, c)),
                        const SizedBox(width: 20),
                        Expanded(flex: 7, child: _buildQuickLoginCard(c, auth.loading)),
                      ],
                    )
                  else ...[
                    _buildLoginCard(auth, c),
                    if (_quickUsers.isNotEmpty) ...[
                      const SizedBox(height: 16),
                      _buildQuickLoginCard(c, auth.loading),
                    ],
                  ],
                  const SizedBox(height: 20),
                  Text.rich(
                    TextSpan(
                      text: 'Order It Up POS • Developed by ',
                      style: TextStyle(fontSize: 11, color: c.mutedForeground),
                      children: [
                        TextSpan(
                          text: 'IndentDev',
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            color: c.foreground,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildLoginCard(AuthState auth, AppColors c) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (!_pinMode) ...[
              const Text('Email', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500)),
              const SizedBox(height: 6),
              TextField(
                controller: _emailCtrl,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  hintText: 'you@business.com',
                ),
              ),
              const SizedBox(height: 16),
              const Text('Password', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500)),
              const SizedBox(height: 6),
              TextField(
                controller: _passwordCtrl,
                obscureText: !_showPassword,
                decoration: InputDecoration(
                  hintText: 'Enter your password',
                  suffixIcon: IconButton(
                    icon: Icon(
                      _showPassword ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                      size: 18,
                      color: c.mutedForeground,
                    ),
                    onPressed: () => setState(() => _showPassword = !_showPassword),
                  ),
                ),
                onSubmitted: (_) => _submit(),
              ),
              const SizedBox(height: 12),
              InkWell(
                onTap: () => setState(() => _rememberMe = !_rememberMe),
                borderRadius: BorderRadius.circular(6),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 18,
                        height: 18,
                        child: Checkbox(
                          value: _rememberMe,
                          materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          onChanged: (v) => setState(() => _rememberMe = v ?? false),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        'Keep me logged in',
                        style: TextStyle(fontSize: 13, color: c.mutedForeground),
                      ),
                    ],
                  ),
                ),
              ),
            ] else ...[
              const Text('Staff PIN', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500)),
              const SizedBox(height: 6),
              TextField(
                controller: _pinCtrl,
                keyboardType: TextInputType.number,
                obscureText: true,
                maxLength: 6,
                decoration: const InputDecoration(
                  hintText: 'Enter 4–6 digit PIN',
                ),
                onSubmitted: (_) => _submit(),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(
                _error!,
                style: TextStyle(color: c.destructive, fontSize: 12, fontWeight: FontWeight.w500),
                textAlign: TextAlign.center,
              ),
            ],
            const SizedBox(height: 16),
            SizedBox(
              height: 44,
              child: ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: c.foreground,
                  foregroundColor: c.background,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                onPressed: auth.loading ? null : _submit,
                child: auth.loading
                    ? SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2, color: c.background),
                      )
                    : const Text('Sign In', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              ),
            ),
            const SizedBox(height: 14),
            Center(
              child: TextButton(
                onPressed: () => context.push('/recover'),
                child: Text(
                  'Forgot password? Recover access',
                  style: TextStyle(fontSize: 13, color: c.mutedForeground),
                ),
              ),
            ),
            const Divider(height: 24),
            Center(
              child: Text.rich(
                TextSpan(
                  text: "Don't have a store account? ",
                  style: TextStyle(fontSize: 12, color: c.mutedForeground),
                  children: [
                    TextSpan(
                      text: 'Register here',
                      style: TextStyle(fontWeight: FontWeight.w600, color: c.foreground),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildQuickLoginCard(AppColors c, bool busy) {
    final branches = <String, String>{};
    for (final u in _quickUsers) {
      final k = u.branchId ?? '__general__';
      branches[k] = u.branchName ?? 'General';
    }

    final q = _quickSearchCtrl.text.trim().toLowerCase();
    final filtered = _quickUsers.where((u) {
      if (_selectedRole != 'all' && u.role.name != _selectedRole) return false;
      final bk = u.branchId ?? '__general__';
      if (_selectedBranch != 'all' && bk != _selectedBranch) return false;
      if (q.isEmpty) return true;
      return u.name.toLowerCase().contains(q) ||
          u.email.toLowerCase().contains(q) ||
          (u.branchName ?? '').toLowerCase().contains(q);
    }).toList();

    final grouped = <String, List<QuickUser>>{};
    for (final u in filtered) {
      final label = u.branchName ?? 'General';
      grouped.putIfAbsent(label, () => []).add(u);
    }

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(Icons.bolt, size: 18, color: c.brand),
                const SizedBox(width: 6),
                const Text('Instant Login',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                const Spacer(),
                OiuBadge(label: '${filtered.length} / ${_quickUsers.length}'),
              ],
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _quickSearchCtrl,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                prefixIcon: Icon(Icons.search, size: 18),
                hintText: 'Search user, email, or branch...',
                isDense: true,
              ),
            ),
            if (branches.length > 1) ...[
              const SizedBox(height: 10),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    _filterChip('All Branches', _selectedBranch == 'all',
                        () => setState(() => _selectedBranch = 'all'), c),
                    ...branches.entries.map((e) => _filterChip(
                          e.value,
                          _selectedBranch == e.key,
                          () => setState(() => _selectedBranch = e.key),
                          c,
                        )),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _filterChip('All', _selectedRole == 'all',
                      () => setState(() => _selectedRole = 'all'), c),
                  ...UserRole.values.map((r) => _filterChip(
                        roleDisplayName(r),
                        _selectedRole == r.name,
                        () => setState(() => _selectedRole = r.name),
                        c,
                      )),
                ],
              ),
            ),
            const SizedBox(height: 10),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 320),
              child: ListView(
                shrinkWrap: true,
                children: grouped.entries.map((entry) {
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 6),
                        child: Text(
                          entry.key.toUpperCase(),
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: c.mutedForeground,
                            letterSpacing: 0.6,
                          ),
                        ),
                      ),
                      ...entry.value.map((u) {
                        final loadingThis = _quickLoadingId == u.id;
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(10),
                            onTap: busy ? null : () => _handleQuickLogin(u.id),
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 12, vertical: 10),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(color: c.border),
                              ),
                              child: Row(
                                children: [
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Flexible(
                                              child: Text(
                                                u.name,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                    fontSize: 13,
                                                    fontWeight: FontWeight.w600),
                                              ),
                                            ),
                                            const SizedBox(width: 8),
                                            OiuBadge(
                                              label: roleDisplayName(u.role),
                                              color: c.brand,
                                              backgroundColor: c.sidebarAccent,
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          u.email,
                                          style: TextStyle(
                                              fontSize: 11,
                                              color: c.mutedForeground),
                                        ),
                                      ],
                                    ),
                                  ),
                                  loadingThis
                                      ? const SizedBox(
                                          width: 16,
                                          height: 16,
                                          child: CircularProgressIndicator(
                                              strokeWidth: 2),
                                        )
                                      : Icon(Icons.arrow_forward,
                                          size: 16, color: c.mutedForeground),
                                ],
                              ),
                            ),
                          ),
                        );
                      }),
                    ],
                  );
                }).toList(),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _filterChip(String label, bool active, VoidCallback onTap, AppColors c) {
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            color: active ? c.brand : c.muted,
            borderRadius: BorderRadius.circular(999),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: active ? Colors.white : c.foreground,
            ),
          ),
        ),
      ),
    );
  }
}
