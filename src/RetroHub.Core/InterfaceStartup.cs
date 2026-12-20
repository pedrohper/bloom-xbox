using System;
using System.Threading.Tasks;

namespace RetroHub.Core
{
    public static class InterfaceStartup
    {
        public static async Task WaitForPageAsync(Func<bool> pending, Func<Task> wait, Action reload, Action timeout)
        {
            await wait();
            if (!pending()) return;

            reload();
            await wait();
            if (pending()) timeout();
        }
    }
}
